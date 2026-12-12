import React from 'react'
import { ChatApi } from 'lingcat-client-protocol'
import ClientManager from '../../ClientManager.ts'
import tipError from '../tipError.ts'
import showSnackbar from '../showSnackbar.ts'
import { LingCatProto, Methods, type IChat, type Package } from 'lingcat-protocol'

export interface JoinChatPromptProps {
    chat: IChat
    /** 加入成功后回调，通知上层重新拉取 chatInfo */
    onJoined?: () => void
}

export function JoinChatPrompt({ chat, onJoined }: JoinChatPromptProps) {
    const [answer, setAnswer] = React.useState('')
    const [submitting, setSubmitting] = React.useState(false)
    const [pending, setPending] = React.useState(false)
    const settings = React.useMemo(() => {
        try {
            return JSON.parse(chat.settings || '{}') as { allow_join?: boolean, join_approval?: boolean }
        } catch {
            return {}
        }
    }, [chat.settings])
    const canJoin = settings.allow_join === true
    const needsApproval = settings.join_approval === true

    React.useEffect(() => {
        const client = ClientManager.getActiveClient()
        if (!client) return
        const listener = (pkg: Package) => {
            if (pkg.method_id !== Methods.Join_Request_Reviewed_Event) return
            const raw = LingCatProto.methods.Join_Request_Reviewed_Event.decode(pkg.data)
            if (raw.chatId !== chat.id) return
            setPending(false)
            if (raw.approved) {
                showSnackbar({ message: '入群申请已通过' })
                onJoined?.()
            } else {
                showSnackbar({ message: '入群申请被拒绝' })
            }
        }
        client.addOnReceiveListener(listener)
        return () => client.removeOnReceiveListener(listener)
    }, [chat.id, onJoined])

    const handleJoin = async () => {
        if (submitting || pending) return
        const client = ClientManager.getActiveClient()
        const session = ClientManager.getActiveSession()
        if (!client || !session) return

        setSubmitting(true)
        try {
            const result = await ChatApi.joinChat(client, {
                access_token: session.token,
                chat_id: chat.id,
                answer: answer.trim() || undefined,
            })
            if (result.pending_approval) {
                setPending(true)
                showSnackbar({ message: '加入申请已提交，等待管理员审批' })
                return
            }
            showSnackbar({ message: '已加入对话' })
            onJoined?.()
        } catch (e) {
            console.log(e)
            tipError(e, '加入对话失败')
        } finally {
            setSubmitting(false)
        }
    }

    return (
        <div style={{
            display: 'flex',
            width: '100%',
            height: '100%',
            alignItems: 'center',
            justifyContent: 'center',
        }}>
            <div style={{
                maxWidth: '300px',
                textAlign: 'center',
            }}>
                {pending ? (
                    <div>
                        <div>加入申请已提交</div>
                        <div style={{ fontSize: '85%', opacity: 0.7, marginTop: '6px' }}>
                            等待管理员批准后即可查看消息。
                        </div>
                    </div>
                ) : canJoin ? (
                    <div>
                        {needsApproval && (
                            <mdui-text-field
                                label="申请理由（可选）"
                                variant="outlined"
                                maxlength={200}
                                style={{ width: '100%', marginBottom: '12px' }}
                                onInput={(e: any) => setAnswer(e.target.value)}
                            />
                        )}
                        <mdui-button onClick={handleJoin} disabled={submitting}>
                            {submitting ? '提交中…' : needsApproval ? '申请加入' : '加入对话'}
                        </mdui-button>
                        {needsApproval && (
                            <div style={{ fontSize: '85%', opacity: 0.7, marginTop: '6px' }}>
                                该群需要管理员审批后才能加入。
                            </div>
                        )}
                    </div>
                ) : (
                    <div>
                        <div>该群未开放加入</div>
                        <div style={{ fontSize: '85%', opacity: 0.7, marginTop: '6px' }}>
                            需要管理员在「对话设定 → 入群」中开启「允许加入」
                        </div>
                    </div>
                )}
            </div>
        </div>
    )
}