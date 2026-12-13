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

const HISTORY_KEY = 'lingcat.message_search_history'

function loadHistory(): string[] {
    try {
        const value = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]')
        return Array.isArray(value) ? value.filter(item => typeof item === 'string').slice(0, 8) : []
    } catch {
        return []
    }
}

function Highlighted({ text, keyword }: { text: string; keyword: string }) {
    const query = keyword.trim()
    if (!query) return <>{text}</>
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const parts = text.split(new RegExp(`(${escaped})`, 'ig'))
    return <>{parts.map((part, index) => part.toLowerCase() === query.toLowerCase()
        ? <mark key={index} style={{ background: 'var(--mdui-color-primary-container)', color: 'inherit', borderRadius: '3px', padding: '0 1px' }}>{part}</mark>
        : part)}</>
}

export default function ChatSearchDialog({ ref, onClose }: ChatSearchDialogProps) {
    ref = ref || React.useRef<Dialog | undefined>(undefined)

    const inputRef = React.useRef<TextField>(null)
    const messageRequestRef = React.useRef(0)
    const [mode, setMode] = React.useState<'chats' | 'messages'>('chats')
    const [keywords, setKeywords] = React.useState({ chats: '', messages: '' })
    const keyword = keywords[mode]
    const [history, setHistory] = React.useState<string[]>(loadHistory)
    const [results, setResults] = React.useState<IChat[]>([])
    const [searching, setSearching] = React.useState(false)
    const [messages, setMessages] = React.useState<IMessage[]>([])
    const [messageSearching, setMessageSearching] = React.useState(false)
    const [messageLoadingMore, setMessageLoadingMore] = React.useState(false)
    const [messageHasMore, setMessageHasMore] = React.useState(false)
    const [chatInfos, setChatInfos] = React.useState<Record<string, IChat>>({})
    const [userInfos, setUserInfos] = React.useState<Record<string, IUser>>({})

    const setKeyword = (value: string) => {
        setKeywords(current => ({ ...current, [mode]: value }))
    }

    const remember = (value: string) => {
        const term = value.trim()
        if (!term) return
        setHistory(current => {
            const next = [term, ...current.filter(item => item !== term)].slice(0, 8)
            localStorage.setItem(HISTORY_KEY, JSON.stringify(next))
            return next
        })
    }

    const loadMessageInfos = React.useCallback(async (list: IMessage[]) => {
        const chatIds = [...new Set(list.map(message => message.chat_id))]
        const userIds = [...new Set(list.map(message => message.sender_user_id).filter((id): id is string => !!id))]
        const [chats, users] = await Promise.all([
            Promise.all(chatIds.map(id => ProfileCache.queryChatInfo(id).catch(() => null))),
            Promise.all(userIds.map(id => ProfileCache.queryUserInfo(id).catch(() => null))),
        ])
        setChatInfos(current => ({
            ...current,
            ...Object.fromEntries(chats.filter((chat): chat is IChat => !!chat).map(chat => [chat.id, chat])),
        }))
        setUserInfos(current => ({
            ...current,
            ...Object.fromEntries(users.filter((user): user is IUser => !!user).map(user => [user.id, user])),
        }))
    }, [])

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
            if (mode === 'chats') setSearching(false)
            else {
                setMessageSearching(false)
                setMessages([])
                setMessageHasMore(false)
            }
            return
        }

        let cancelled = false
        const request = ++messageRequestRef.current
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
                        offset: 0,
                    })
                    if (cancelled || request !== messageRequestRef.current) return
                    setMessages(page.messages)
                    setMessageHasMore(page.has_more)
                    await loadMessageInfos(page.messages)
                }
            } catch (e) {
                if (cancelled) return
                tipError(e, mode === 'chats' ? '搜索失败' : '搜索消息失败')
                if (mode === 'chats') setResults([])
                else {
                    setMessages([])
                    setMessageHasMore(false)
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
    }, [keyword, mode, loadMessageInfos])

    const loadMoreMessages = async () => {
        if (messageLoadingMore || !messageHasMore || !keyword.trim()) return
        const query = keyword.trim()
        const request = messageRequestRef.current
        setMessageLoadingMore(true)
        try {
            const client = ClientManager.getActiveClient()
            const session = ClientManager.getActiveSession()
            if (!client || !session) return
            const page = await ChatApi.searchChatMessages(client, {
                access_token: session.token,
                query,
                limit: 50,
                offset: messages.length,
            })
            if (request !== messageRequestRef.current || query !== keyword.trim()) return
            setMessages(current => [...current, ...page.messages.filter(message => !current.some(item => item.chat_id === message.chat_id && item.id === message.id))])
            setMessageHasMore(page.has_more)
            await loadMessageInfos(page.messages)
        } catch (e) {
            tipError(e, '加载更多消息失败')
        } finally {
            setMessageLoadingMore(false)
        }
    }

    const openMessage = (message: IMessage) => {
        remember(keyword)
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
        remember(keyword)
        ref.current!.open = false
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

            {!keyword.trim() && history.length > 0 && (
                <div style={{ marginTop: '10px' }}>
                    <div style={{ fontSize: '85%', color: 'var(--mdui-color-on-surface-variant)', marginBottom: '6px' }}>最近搜索</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {history.map(term => (
                            <mdui-chip key={term} onClick={() => setKeyword(term)}>{term}</mdui-chip>
                        ))}
                    </div>
                </div>
            )}

            <div
                style={{ marginTop: '10px', maxHeight: '50vh', overflowY: 'auto', minHeight: '80px' }}
                onScroll={(e) => {
                    if (mode !== 'messages') return
                    const el = e.currentTarget
                    if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) void loadMoreMessages()
                }}
            >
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
                            const avatarHash = user?.avatar_file_hash || chat?.avatar_file_hash
                            return (
                                <mdui-list-item
                                    key={`${message.chat_id}:${message.id}`}
                                    rounded
                                    onClick={() => openMessage(message)}
                                    description-line={2}
                                >
                                    <Avatar
                                        slot="icon"
                                        src={avatarHash ? getFileUrl(avatarHash, SessionEnv.myFileAccessToken) : default_avatar}
                                    />
                                    <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                        <Highlighted text={snippet(message.text)} keyword={keyword} />
                                    </span>
                                    <span slot="description">
                                        {chat?.title || chat?.chat_unique || message.chat_id}
                                        {' · '}
                                        {message.system ? '系统消息' : (user?.nickname || message.sender_user_id || '未知用户')}
                                        {' · '}{new Date(message.time).toLocaleString()}
                                    </span>
                                </mdui-list-item>
                            )
                        })}
                        {messageLoadingMore && (
                            <div style={{ padding: '10px', textAlign: 'center', color: 'var(--mdui-color-on-surface-variant)', fontSize: '85%' }}>
                                正在加载更多…
                            </div>
                        )}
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
