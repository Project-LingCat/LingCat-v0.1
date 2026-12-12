import ReactClient from 'react-dom/client'
import React from 'react'
import { Dialog } from 'mdui'
import { NotificationApi } from 'lingcat-client-protocol'
import ClientManager from '../../ClientManager.ts'
import tipError from '../tipError.ts'
import showSnackbar from '../showSnackbar.ts'
import { Router } from '../routes/Router.ts'
import JoinRequestsDialog from '../chat/JoinRequestsDialog.tsx'

interface NotificationsDialogProps {
    ref?: React.RefObject<Dialog | undefined>
    onClose?: () => void
    onUnreadChange?: (count: number) => void
}

function formatTime(value: number) {
    return value ? new Date(value).toLocaleString() : ''
}

export function NotificationsDialog({ ref, onClose, onUnreadChange }: NotificationsDialogProps) {
    ref = ref || React.useRef<Dialog | undefined>(undefined)
    const [items, setItems] = React.useState<any[]>([])
    const [unread, setUnread] = React.useState(0)
    const [loading, setLoading] = React.useState(true)

    const load = React.useCallback(async () => {
        const client = ClientManager.getActiveClient()
        const session = ClientManager.getActiveSession()
        if (!client || !session) return
        setLoading(true)
        try {
            const result = await NotificationApi.list(client, { access_token: session.token, limit: 100 })
            setItems(result.notifications)
            setUnread(result.unreadCount)
            onUnreadChange?.(result.unreadCount)
        } catch (e) {
            tipError(e, '加载通知失败')
        } finally {
            setLoading(false)
        }
    }, [onUnreadChange])

    React.useEffect(() => {
        const el = ref.current
        if (!el) return
        void load()
        const handleClosed = (e: Event) => {
            if (e.target !== el) return
            onClose?.()
        }
        el.addEventListener('closed', handleClosed)
        el.updateComplete.then(() => requestAnimationFrame(() => { el.open = true }))
        return () => el.removeEventListener('closed', handleClosed)
    }, [load, onClose])

    const openNotification = (item: any) => {
        if (!item?.chat_id) return
        if (item.type === 'join_request') {
            if (ref.current) ref.current.open = false
            window.setTimeout(() => JoinRequestsDialog.show(item.chat_id), 160)
            return
        }
        if (item.type === 'join_result') {
            if (ref.current) ref.current.open = false
            void Router.navigate({ to: '/chat/$chatId', params: { chatId: item.chat_id } })
        }
    }

    const markAllRead = async () => {
        const client = ClientManager.getActiveClient()
        const session = ClientManager.getActiveSession()
        if (!client || !session) return
        try {
            const count = await NotificationApi.markRead(client, { access_token: session.token, all: true })
            setUnread(count)
            onUnreadChange?.(count)
            setItems((list) => list.map((item) => ({ ...item, read_at: item.read_at ?? Date.now() })))
            showSnackbar({ message: '已全部标记为已读' })
        } catch (e) {
            tipError(e, '标记已读失败')
        }
    }

    return (
        <mdui-dialog ref={ref as any} close-on-overlay-click close-on-esc>
            <span slot="headline">{unread > 0 ? `通知（${unread} 条未读）` : '通知'}</span>
            <mdui-list>
                {loading && <mdui-list-item rounded disabled headline="正在加载…" />}
                {!loading && items.length === 0 && <mdui-list-item rounded disabled headline="暂无通知" />}
                {items.map((item) => (
                    <mdui-list-item
                        key={item.id}
                        rounded
                        icon="notifications"
                        onClick={() => openNotification(item)}
                        headline-line={1}
                        description-line={2}
                    >
                        {item.title || '通知'}
                        <span slot="description">
                            {(item.body || '').trim()}{item.body ? ' · ' : ''}{formatTime(item.created_at)}
                        </span>
                        {!item.read_at && <mdui-icon slot="end-icon" name="circle" style={{ fontSize: 10 }} />}
                    </mdui-list-item>
                ))}
            </mdui-list>
            <mdui-button slot="action" variant="text" onClick={() => void load()}>刷新</mdui-button>
            <mdui-button slot="action" variant="text" onClick={() => void markAllRead()}>全部已读</mdui-button>
        </mdui-dialog>
    )
}

NotificationsDialog.show = function (
    onUnreadChange?: (count: number) => void,
    onClosed?: () => void,
) {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = ReactClient.createRoot(container)
    const onClose = () => {
        root.unmount()
        container.remove()
        onClosed?.()
    }
    root.render(<NotificationsDialog onClose={onClose} onUnreadChange={onUnreadChange} />)
}

export default NotificationsDialog
