import ReactClient from 'react-dom/client'
import React from 'react'
import { Dialog } from 'mdui'
import { LingCatProto, Methods, type IJoinChatRequest, type IUser, type Package } from 'lingcat-protocol'
import { ChatApi } from 'lingcat-client-protocol'
import ClientManager from '../../ClientManager.ts'
import ProfileCache from '../../ProfileCache.ts'
import tipError from '../tipError.ts'
import showSnackbar from '../showSnackbar.ts'

interface JoinRequestsDialogProps {
    ref?: React.RefObject<Dialog | undefined>
    chatId: string
    onClose?: () => void
}

function formatTime(value: number) {
    return value ? new Date(value).toLocaleString() : ''
}

export function JoinRequestsDialog({ ref, chatId, onClose }: JoinRequestsDialogProps) {
    ref = ref || React.useRef<Dialog | undefined>(undefined)
    const [items, setItems] = React.useState<IJoinChatRequest[]>([])
    const [users, setUsers] = React.useState<Record<string, IUser>>({})
    const [loading, setLoading] = React.useState(true)
    const [busy, setBusy] = React.useState<string | null>(null)
    const [error, setError] = React.useState<string | null>(null)

    const load = React.useCallback(async () => {
        const client = ClientManager.getActiveClient()
        const session = ClientManager.getActiveSession()
        if (!client || !session) return
        setLoading(true)
        setError(null)
        try {
            const requests = await ChatApi.listJoinRequests(client, {
                access_token: session.token,
                chat_id: chatId,
                limit: 100,
            })
            setItems(requests)
            const infos = await Promise.all(requests.map(request => ProfileCache.queryUserInfo(request.user_id).catch(() => null)))
            const next: Record<string, IUser> = {}
            infos.forEach((user, index) => {
                if (user) next[requests[index].user_id] = user
            })
            setUsers(next)
        } catch (e: any) {
            setError(e?.message || '加载入群申请失败')
        } finally {
            setLoading(false)
        }
    }, [chatId])

    React.useEffect(() => {
        const el = ref.current
        if (!el) return
        void load()
        const client = ClientManager.getActiveClient()
        const listener = (pkg: Package) => {
            if (pkg.method_id !== Methods.Join_Requests_Changed_Event) return
            const raw = LingCatProto.methods.Join_Requests_Changed_Event.decode(pkg.data)
            if (raw.chatId === chatId) void load()
        }
        client?.addOnReceiveListener(listener)
        const handleClosed = (e: Event) => {
            if (e.target !== el) return
            onClose?.()
        }
        el.addEventListener('closed', handleClosed)
        el.updateComplete.then(() => requestAnimationFrame(() => { el.open = true }))
        return () => {
            client?.removeOnReceiveListener(listener)
            el.removeEventListener('closed', handleClosed)
        }
    }, [load, onClose, chatId])

    const review = async (request: IJoinChatRequest, approve: boolean) => {
        const client = ClientManager.getActiveClient()
        const session = ClientManager.getActiveSession()
        if (!client || !session || busy) return
        setBusy(request.id)
        try {
            await ChatApi.reviewJoinRequest(client, {
                access_token: session.token,
                request_id: request.id,
                approve,
            })
            showSnackbar({ message: approve ? '已批准入群申请' : '已拒绝入群申请' })
            await load()
        } catch (e) {
            tipError(e, '处理入群申请失败')
        } finally {
            setBusy(null)
        }
    }

    return (
        <mdui-dialog ref={ref as any} close-on-overlay-click close-on-esc>
            <span slot="headline">入群申请</span>
            <mdui-list>
                {loading && <mdui-list-item rounded disabled headline="正在加载…" />}
                {!loading && error && <mdui-list-item rounded disabled headline={error} />}
                {!loading && !error && items.length === 0 && <mdui-list-item rounded disabled headline="暂无待审批申请" />}
                {!loading && !error && items.map(request => {
                    const user = users[request.user_id]
                    return (
                        <mdui-list-item key={request.id} rounded nonclickable description-line={3}>
                            {user?.nickname || request.user_id}
                            <span slot="description">
                                {(request.answer || '未填写申请理由').trim()}
                                {request.answer ? ' · ' : ''}{formatTime(request.created_at)}
                            </span>
                            <div slot="end-icon" style={{ display: 'flex', gap: '4px' }} onClick={(e) => e.stopPropagation()}>
                                <mdui-button variant="text" disabled={busy === request.id} onClick={() => void review(request, true)}>批准</mdui-button>
                                <mdui-button variant="text" disabled={busy === request.id} onClick={() => void review(request, false)}>拒绝</mdui-button>
                            </div>
                        </mdui-list-item>
                    )
                })}
            </mdui-list>
            <mdui-button slot="action" variant="text" onClick={() => void load()}>刷新</mdui-button>
            <mdui-button slot="action" variant="text" onClick={() => { if (ref.current) ref.current.open = false }}>关闭</mdui-button>
        </mdui-dialog>
    )
}

JoinRequestsDialog.show = function (chatId: string) {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = ReactClient.createRoot(container)
    const onClose = () => {
        root.unmount()
        container.remove()
    }
    root.render(<JoinRequestsDialog chatId={chatId} onClose={onClose} />)
}

export default JoinRequestsDialog
