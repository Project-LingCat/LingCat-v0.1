import React from 'react'
import { ChatApi } from 'lingcat-client-protocol'
import { LingCatProto, Methods, type IMessage, type IMessageEntity, type Package } from 'lingcat-protocol'
import ClientManager from '../../ClientManager.ts'
import tipError from '../tipError.ts'
import { useChatMessageStore } from './useChatMessageStore.ts'

const PAGE_SIZE = 30

export interface UseChatMessagesOptions {
    chatId: string
    /** 非成员不加载 */
    isMember: boolean
    /** 首次进入时从这条未读消息附近加载；为空则加载最新一页 */
    initialFirstUnreadId?: number
    /** 新消息追加到 store 后触发（用于"在底部时自动滚到底"） */
    onNewMessage?: (message: IMessage) => void
}

/** 初始页返回时，保留请求期间通过 WebSocket 到达的消息，避免自己刚发的消息被替换掉。 */
function mergeWithPending(messages: IMessage[]): IMessage[] {
    const { messageMap, sortedIds } = useChatMessageStore.getState()
    const merged = new Map<number, IMessage>()
    for (const message of messages) merged.set(message.id, message)
    for (const id of sortedIds) {
        const pending = messageMap.get(id)
        if (pending) merged.set(id, pending)
    }
    return [...merged.values()].sort((a, b) => a.id - b.id)
}

/** 从 ClientManager 拿 client + token。失败抛错。 */
function requireClient() {
    const client = ClientManager.getActiveClient()
    const session = ClientManager.getActiveSession()
    if (!client || !session) throw new Error('no active client/session')
    return { client, token: session.token }
}

export function useChatMessages({
    chatId,
    isMember,
    initialFirstUnreadId,
    onNewMessage,
}: UseChatMessagesOptions) {
    const sortedIds = useChatMessageStore(s => s.sortedIds)
    const firstItemIndex = useChatMessageStore(s => s.firstItemIndex)

    const [loading, setLoading] = React.useState(false)
    const loadingOlderRef = React.useRef(false)
    const loadingNewerRef = React.useRef(false)
    const hasOlderRef = React.useRef(true)
    const hasNewerRef = React.useRef(true)
    const lastMarkedReadRef = React.useRef(0)

    React.useEffect(() => {
        lastMarkedReadRef.current = 0
    }, [chatId])

    const markRead = React.useCallback((messageId?: number) => {
        const ids = useChatMessageStore.getState().sortedIds
        const latest = messageId ?? ids[ids.length - 1]
        if (!latest || latest <= lastMarkedReadRef.current) return
        lastMarkedReadRef.current = latest
        try {
            const { client, token } = requireClient()
            void ChatApi.markChatRead(client, {
                access_token: token,
                chat_id: chatId,
                message_id: latest,
            }).catch(() => {
                if (lastMarkedReadRef.current === latest) lastMarkedReadRef.current = 0
            })
        } catch {
            if (lastMarkedReadRef.current === latest) lastMarkedReadRef.current = 0
        }
    }, [chatId])

    // 用 ref 拿最新的 onNewMessage，避免它变化时重订阅 WebSocket
    const onNewMessageRef = React.useRef(onNewMessage)
    React.useEffect(() => { onNewMessageRef.current = onNewMessage })

    // ============================================================
    //  初始化：切换对话时清空 + 从未读位置或最新一页加载
    // ============================================================
    React.useEffect(() => {
        if (!isMember) return
        let cancelled = false

        useChatMessageStore.getState().clear()
        hasOlderRef.current = true
        hasNewerRef.current = true
        setLoading(true)

        ;(async () => {
            loadingOlderRef.current = true
            try {
                const { client, token } = requireClient()
                if (initialFirstUnreadId != null) {
                    const contextSize = Math.floor(PAGE_SIZE / 2)
                    const [older, newer] = await Promise.all([
                        ChatApi.getChatMessagesPage(client, {
                            access_token: token,
                            chat_id: chatId,
                            before: initialFirstUnreadId,
                            limit: contextSize,
                        }),
                        ChatApi.getChatMessagesPage(client, {
                            access_token: token,
                            chat_id: chatId,
                            after: initialFirstUnreadId - 1,
                            limit: PAGE_SIZE - contextSize,
                        }),
                    ])
                    if (cancelled) return
                    const merged = [...older.messages, ...newer.messages]
                    if (merged.length === 0) {
                        const page = await ChatApi.getChatMessagesPage(client, {
                            access_token: token,
                            limit: PAGE_SIZE,
                            chat_id: chatId,
                        })
                        if (cancelled) return
                        hasOlderRef.current = page.hasMore
                        hasNewerRef.current = false
                        useChatMessageStore.getState().initMessages(mergeWithPending(page.messages))
                    } else {
                        hasOlderRef.current = older.hasMore
                        hasNewerRef.current = newer.hasMore
                        useChatMessageStore.getState().initMessages(mergeWithPending(merged))
                    }
                } else {
                    const page = await ChatApi.getChatMessagesPage(client, {
                        access_token: token,
                        limit: PAGE_SIZE,
                        chat_id: chatId,
                    })
                    if (cancelled) return
                    hasOlderRef.current = page.hasMore
                    hasNewerRef.current = false
                    useChatMessageStore.getState().initMessages(mergeWithPending(page.messages))
                    const latest = page.messages[page.messages.length - 1]
                    if (latest) markRead(latest.id)
                }
            } catch (e) {
                if (!cancelled) tipError(e, '拉取消息失败')
            } finally {
                loadingOlderRef.current = false
                if (!cancelled) setLoading(false)
            }
        })()

        return () => {
            cancelled = true
        }
    }, [chatId, isMember, initialFirstUnreadId, markRead])

    // ============================================================
    //  WebSocket：编辑事件 + 新消息
    // ============================================================
    React.useEffect(() => {
        if (!isMember) return
        const client = ClientManager.getActiveClient()
        if (!client) return

        const callback = (pkg: Package) => {
            const { appendMessages, updateMessage } = useChatMessageStore.getState()

            if (pkg.method_id === Methods.Message_Edited_Event) {
                const raw = LingCatProto.methods.Message_Edited_Event.decode(pkg.data)
                if (chatId !== raw.chatId) return
                updateMessage(raw.id, {
                    text: raw.text,
                    entities: (raw.entities ?? []).map(e => ({
                        type: e.type as IMessageEntity['type'],
                        offset: e.offset ?? 0,
                        length: e.length ?? 0,
                        data: e.data ?? undefined,
                    })),
                    edited_at: Number(raw.editedAt),
                })
                return
            }

            if (pkg.method_id === Methods.Message_Recalled_Event) {
                const raw = LingCatProto.methods.Message_Recalled_Event.decode(pkg.data)
                if (chatId !== raw.chatId) return
                updateMessage(raw.messageId, {
                    text: '',
                    entities: [],
                    recalled_at: Number(raw.recalledAt ?? 0),
                })
                return
            }

            if (pkg.method_id === Methods.Receive_Chat_Message_Event) {
                const raw = LingCatProto.methods.Receive_Chat_Message_Event.decode(pkg.data).msg
                if (!raw || chatId !== raw.chatId) return
                if (useChatMessageStore.getState().messageMap.has(raw.id!)) return

                const message: IMessage = {
                    id: raw.id!,
                    text: raw.text!,
                    time: Number(raw.time ?? 0),
                    sender_user_id: raw.senderUserId,
                    system: raw.system,
                    chat_id: raw.chatId!,
                    client_message_id: raw.clientMessageId,
                    entities: (raw.entities ?? []).map(e => ({
                        type: e.type as IMessageEntity['type'],
                        offset: e.offset ?? 0,
                        length: e.length ?? 0,
                        data: e.data ?? undefined,
                    })),
                }
                appendMessages([message])
                onNewMessageRef.current?.(message)
            }
        }

        client.addOnReceiveListener(callback)
        return () => client.removeOnReceiveListener(callback)
    }, [chatId, isMember])

    // ============================================================
    //  分页：向上 / 向下
    // ============================================================
    const loadOlder = React.useCallback(async () => {
        if (loadingOlderRef.current || !hasOlderRef.current || !isMember) return
        loadingOlderRef.current = true
        try {
            const { sortedIds: ids, prependMessages } = useChatMessageStore.getState()
            if (ids.length === 0) return
            const oldestId = ids[0]

            const { client, token } = requireClient()
            const page = await ChatApi.getChatMessagesPage(client, {
                access_token: token,
                chat_id: chatId,
                before: oldestId,
                limit: PAGE_SIZE,
            })
            hasOlderRef.current = page.hasMore
            if (page.messages.length > 0) prependMessages(page.messages)
        } catch (e) {
            console.error('加载更旧消息失败:', e)
            tipError(e, '无法加载旧的消息')
        } finally {
            loadingOlderRef.current = false
        }
    }, [chatId, isMember])

    const loadNewer = React.useCallback(async () => {
        if (loadingNewerRef.current || !isMember || !hasNewerRef.current) return
        loadingNewerRef.current = true
        try {
            const { sortedIds: ids, appendMessages } = useChatMessageStore.getState()
            if (ids.length === 0) return
            const newestId = ids[ids.length - 1]

            const { client, token } = requireClient()
            const page = await ChatApi.getChatMessagesPage(client, {
                access_token: token,
                chat_id: chatId,
                after: newestId,
                limit: PAGE_SIZE,
            })
            hasNewerRef.current = page.hasMore
            if (page.messages.length > 0) appendMessages(page.messages)
        } catch (e) {
            console.error('加载新消息失败:', e)
            tipError(e, '无法加载新的消息')
        } finally {
            loadingNewerRef.current = false
        }
    }, [chatId, isMember])

    return { sortedIds, firstItemIndex, loadOlder, loadNewer, loading, markRead }
}
