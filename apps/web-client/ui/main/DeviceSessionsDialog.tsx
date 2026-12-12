import ReactClient from 'react-dom/client'
import React from 'react'
import { dialog, Dialog } from 'mdui'
import { UserApi } from 'lingcat-client-protocol'
import ClientManager from '../../ClientManager.ts'
import tipError from '../tipError.ts'
import showSnackbar from '../showSnackbar.ts'

interface DeviceSessionsDialogProps {
    ref?: React.RefObject<Dialog | undefined>
    onClose?: () => void
}

function formatTime(value: number) {
    if (!value) return '未知'
    return new Date(value).toLocaleString()
}

export function DeviceSessionsDialog({ ref, onClose }: DeviceSessionsDialogProps) {
    ref = ref || React.useRef<Dialog | undefined>(undefined)
    const [sessions, setSessions] = React.useState<any[]>([])
    const [loading, setLoading] = React.useState(true)

    const load = React.useCallback(async () => {
        const client = ClientManager.getActiveClient()
        const session = ClientManager.getActiveSession()
        if (!client || !session) return
        setLoading(true)
        try {
            setSessions(await UserApi.listSessions(client, { access_token: session.token }))
        } catch (e) {
            tipError(e, '加载登录设备失败')
        } finally {
            setLoading(false)
        }
    }, [])

    React.useEffect(() => {
        const el = ref.current
        if (!el) return
        void load()

        const handleClosed = (e: Event) => {
            if (e.target !== el) return
            onClose?.()
        }
        el.addEventListener('closed', handleClosed)
        el.updateComplete.then(() => {
            requestAnimationFrame(() => { el.open = true })
        })
        return () => el.removeEventListener('closed', handleClosed)
    }, [load, onClose])

    const revoke = (session: any) => {
        dialog({
            headline: '下线设备',
            body: `确定要下线「${session.deviceName || session.deviceId || session.sessionId}」吗？`,
            closeOnEsc: true,
            closeOnOverlayClick: true,
            actions: [
                { text: '取消', onClick: () => true },
                {
                    text: '下线',
                    variant: 'text',
                    onClick: () => {
                        void (async () => {
                            const client = ClientManager.getActiveClient()
                            const current = ClientManager.getActiveSession()
                            if (!client || !current) return
                            try {
                                await UserApi.revokeSession(client, {
                                    access_token: current.token,
                                    session_id: session.sessionId,
                                })
                                showSnackbar({ message: '设备已下线' })
                                await load()
                            } catch (e) {
                                tipError(e, '下线设备失败')
                            }
                        })()
                        return true
                    },
                },
            ],
        })
    }

    return (
        <mdui-dialog ref={ref as any} close-on-overlay-click close-on-esc>
            <span slot="headline">登录设备</span>
            <mdui-list>
                {loading && <mdui-list-item rounded disabled headline="正在加载…" />}
                {!loading && sessions.length === 0 && <mdui-list-item rounded disabled headline="暂无登录设备" />}
                {sessions.map((session) => (
                    <mdui-list-item
                        key={session.sessionId}
                        rounded
                        nonclickable
                        icon="devices"
                        headline-line={1}
                        description-line={1}
                    >
                        {session.deviceName || session.deviceId || '未知设备'}
                        <span slot="description">
                            最近活跃：{formatTime(session.lastSeenAt)}{session.current ? ' · 当前设备' : ''}
                        </span>
                        {session.current
                            ? <mdui-icon slot="end-icon" name="check_circle" />
                            : <mdui-button slot="end-icon" variant="text" onClick={() => revoke(session)}>下线</mdui-button>}
                    </mdui-list-item>
                ))}
            </mdui-list>
            <mdui-button slot="action" variant="text" onClick={() => void load()}>刷新</mdui-button>
        </mdui-dialog>
    )
}

DeviceSessionsDialog.show = function () {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = ReactClient.createRoot(container)
    const onClose = () => {
        root.unmount()
        container.remove()
    }
    root.render(<DeviceSessionsDialog onClose={onClose} />)
}

export default DeviceSessionsDialog
