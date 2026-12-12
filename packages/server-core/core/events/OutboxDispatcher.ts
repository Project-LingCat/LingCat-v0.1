import { LingCatProto, Methods, Package } from 'lingcat-protocol'
import type ConnectionRegistry from '../realtime/ConnectionRegistry.ts'
import { broadcastToUserClients } from '../realtime/broadcaster.ts'
import OutboxDataBase from './OutboxDataBase.ts'
import { ChatSummaryDataBase, UserChatLinker } from '../../modules/chat/index.ts'
import { NotificationDataBase } from '../../modules/notifications/index.ts'

export default class OutboxDispatcher {
    private timer?: ReturnType<typeof setInterval>
    private running = false

    constructor(private connections: ConnectionRegistry, private intervalMs = 200) { }

    start() {
        if (this.timer) return
        void this.tick()
        this.timer = setInterval(() => void this.tick(), this.intervalMs)
        this.timer.unref?.()
    }

    stop() {
        if (this.timer) clearInterval(this.timer)
        this.timer = undefined
    }

    async tick() {
        if (this.running) return
        this.running = true
        try {
            const events = await OutboxDataBase.pending()
            for (const event of events) {
                try {
                    if (event.type === 'chat.message_appended') {
                        const payload = JSON.parse(event.payload)
                        await ChatSummaryDataBase.apply(payload)
                        const members = await UserChatLinker.queryUsersOfChat(payload.chat_id)
                        for (const user_id of members) {
                            if (user_id === payload.sender_user_id) continue
                            if (this.connections.isOnline(user_id)) continue
                            await NotificationDataBase.create({
                                user_id,
                                type: 'message',
                                title: '新消息',
                                body: payload.text,
                                chat_id: payload.chat_id,
                                message_id: payload.id,
                            })
                        }
                        members.forEach((user_id) => broadcastToUserClients(this.connections, user_id, (send) => {
                            send(Package.encode({
                                method_id: Methods.Update_My_Chats_Event,
                                flags: 0,
                                data: LingCatProto.methods.Update_My_Chats_Event.encode({}).finish(),
                            }))
                        }))
                    }
                    await OutboxDataBase.markProcessed(event.id)
                } catch (error) {
                    console.error('[Outbox] failed to process event', event.id, error)
                    await OutboxDataBase.markFailed(event.id, error)
                }
            }
        } finally {
            this.running = false
        }
    }
}
