import ReactClient from 'react-dom/client'
import React from 'react'
import { Dialog, TextField } from 'mdui'
import type { IChat, IMessage, IUser } from 'lingcat-protocol'
import { ChatApi } from 'lingcat-client-protocol'
import ClientManager from '../../ClientManager.ts'
import default_avatar from '../../default_avatar.png'
import getFileUrl from '../../lib/getFileUrl.ts'
import SessionEnv from '../../SessionEnv.ts'
import Avatar from '../Avatar.tsx'
import ChatProfileDialog from '../viewer/ChatProfileDialog.tsx'
import tipError from '../tipError.ts'
import RemarksCache from '../../RemarksCache.ts'
import SearchFeedback from './SearchFeedback.tsx'
import ProfileCache from '../../ProfileCache.ts'
import { Router } from '../routes/Router.ts'
import { useChatMessageStore } from '../chat/useChatMessageStore.ts'

interface ChatSearchDialogProps {
    ref?: React.RefObject<Dialog | undefined>
    onClose?: () => void
}

export default function ChatSearchDialog({ ref, onClose }: ChatSearchDialogProps) {
    ref = ref || React.useRef<Dialog | undefined>(undefined)

    const inputRef = React.useRef<TextField>(null)
    const [keyword, setKeyword] = React.useState('')
    const [results, setResults] = React.useState<IChat[]>([])
    const [searching, setSearching] = React.useState(false)
    const [mode, setMode] = React.useState<'chats' | 'messages'>('chats')
    const [messages, setMessages] = React.useState<IMessage[]>([])
    const [messageSearching, setMessageSearching] = React.useState(false)
    const [chatInfos, setChatInfos] = React.useState<Record<string, IChat>>({})
    const [userInfos, setUserInfos] = React.useState<Record<string, IUser>>({})

    // 打开弹窗并聚焦输入框
    React.useEffect(() => {
        const el = ref.current
        if (!el) return
        let cancelled = false

        const handleClosed = (e: Event) => {
            if (e.target !== el) return
            onClose?.()
        }
        el.addEventListener('closed', handleClosed)

        el.updateComplete.then(() => {
            if (cancelled) return
            requestAnimationFrame(() => {
                if (cancelled) return
                el.open = true
                inputRef.current?.focus()
            })
        })

        return () => {
            cancelled = true
            el.removeEventListener('closed', handleClosed)
        }
    }, [onClose])

    // 关键词变化后防抖搜索
    React.useEffect(() => {
        const kw = keyword.trim()
        if (!kw) {
            setResults([])
            setMessages([])
            setSearching(false)
            setMessageSearching(false)
            return
        }

        let cancelled = false
        if (mode === 'chats') setSearching(true)
        else setMessageSearching(true)
        const timer = window.setTimeout(async () => {
            try {
                const client = ClientManager.getActiveClient()
                const session = ClientManager.getActiveSession()
                if (!client || !session) return
                if (mode === 'chats') {
                    const chats = await ChatApi.searchMyChats(client, {
                        access_token: session.token,
                        keyword: kw,
                    })
                    if (!cancelled) setResults(chats)
                } else {
                    const page = await ChatApi.searchChatMessages(client, {
                        access_token: session.token,
                        query: kw,
                        limit: 50,
                    })
                    if (cancelled) return
                    setMessages(page.messages)
                    const chatIds = [...new Set(page.messages.map(message => message.chat_id))]
                    const userIds = [...new Set(page.messages.map(message => message.sender_user_id).filter((id): id is string => !!id))]
                    const [chats, users] = await Promise.all([
                        Promise.all(chatIds.map(id => ProfileCache.queryChatInfo(id).catch(() => null))),
                        Promise.all(userIds.map(id => ProfileCache.queryUserInfo(id).catch(() => null))),
                    ])
                    if (cancelled) return
                    setChatInfos(Object.fromEntries(chats.filter((chat): chat is IChat => !!chat).map(chat => [chat.id, chat])))
                    setUserInfos(Object.fromEntries(users.filter((user): user is IUser => !!user).map(user => [user.id, user])))
                }
            } catch (e) {
                if (!cancelled) {
                    tipError(e, mode === 'chats' ? '搜索失败' : '搜索消息失败')
                    if (mode === 'chats') setResults([])
                    else setMessages([])
                }
            } finally {
                if (!cancelled) {
                    if (mode === 'chats') setSearching(false)
                    else setMessageSearching(false)
                }
            }
        }, 300)

        return () => {
            cancelled = true
            window.clearTimeout(timer)
        }
    }, [keyword, mode])

    const openMessage = (message: IMessage) => {
        ref.current!.open = false
        void Router.navigate({ to: '/chat/$chatId', params: { chatId: message.chat_id } }).then(() => {
            useChatMessageStore.getState().requestScrollToSeq(message.id)
        })
    }

    const snippet = (text: string) => {
        const kw = keyword.trim()
        const compact = text.replace(/\r\n|\r|\n/g, ' ').replace(/\s+/g, ' ')
        if (!kw) return compact.slice(0, 120)
        const index = compact.toLowerCase().indexOf(kw.toLowerCase())
        if (index < 0) return compact.slice(0, 120)
        const start = Math.max(0, index - 36)
        return (start > 0 ? '…' : '') + compact.slice(start, start + 120) + (start + 120 < compact.length ? '…' : '')
    }

    const openProfile = (chatId: string) => {
        ref.current!.open = false
        // 等搜索弹窗关闭、卸载后再打开对话信息。
        window.setTimeout(() => ChatProfileDialog.show(chatId), 0)
    }

    return (
        <mdui-dialog ref={ref as any} close-on-overlay-click close-on-esc headline="搜索">
            <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                <mdui-chip variant="filter" selectable selected={mode === 'chats'} onClick={() => setMode('chats')}>对话</mdui-chip>
                <mdui-chip variant="filter" selectable selected={mode === 'messages'} onClick={() => setMode('messages')}>消息</mdui-chip>
            </div>
            <mdui-text-field
                variant="outlined"
                placeholder={mode === 'chats' ? '搜索对话标题、标识符或用户...' : '搜索消息内容...'}
                ref={inputRef as any}
                value={keyword}
                onInput={(e: React.FormEvent) => {
                    setKeyword((e.target as TextField).value)
                }}
                style={{ width: '100%' }}
                clearable
            />

            <div style={{ marginTop: '10px', maxHeight: '50vh', overflowY: 'auto', minHeight: '80px' }}>
                {mode === 'chats' ? (
                    <>
                        <SearchFeedback
                            busy={searching}
                            count={results.length}
                            hasQuery={!!keyword.trim()}
                            emptyText="输入关键词查找对话"
                        />
                        {!searching && keyword.trim() && results.map(chat => {
                            const remark = chat.peer_user_id ? RemarksCache.get(chat.peer_user_id) : undefined
                            return (
                                <mdui-list-item
                                    key={chat.id}
                                    rounded
                                    onClick={() => openProfile(chat.id)}
                                    headline={remark || chat.title || '私聊'}
                                >
                                    <Avatar
                                        slot="icon"
                                        src={chat.avatar_file_hash
                                            ? getFileUrl(chat.avatar_file_hash, SessionEnv.myFileAccessToken)
                                            : default_avatar}
                                    />
                                    <span slot="description">{chat.last_message_text}</span>
                                </mdui-list-item>
                            )
                        })}
                    </>
                ) : (
                    <>
                        <SearchFeedback
                            busy={messageSearching}
                            count={messages.length}
                            hasQuery={!!keyword.trim()}
                            emptyText="输入关键词搜索消息"
                        />
                        {!messageSearching && keyword.trim() && messages.map(message => {
                            const chat = chatInfos[message.chat_id]
                            const user = message.sender_user_id ? userInfos[message.sender_user_id] : undefined
                            return (
                                <mdui-list-item
                                    key={`${message.chat_id}:${message.id}`}
                                    rounded
                                    onClick={() => openMessage(message)}
                                    description-line={2}
                                >
                                    {chat?.title || chat?.chat_unique || message.chat_id}
                                    <span slot="description">
                                        {message.system ? '系统消息' : (user?.nickname || message.sender_user_id || '未知用户')}
                                        {' · '}{snippet(message.text)}
                                        {' · '}{new Date(message.time).toLocaleString()}
                                    </span>
                                </mdui-list-item>
                            )
                        })}
                    </>
                )}
            </div>
        </mdui-dialog>
    )
}

ChatSearchDialog.show = function () {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = ReactClient.createRoot(container)

    const onClose = () => {
        root.unmount()
        container.remove()
    }
    root.render(<ChatSearchDialog onClose={onClose} />)
}
