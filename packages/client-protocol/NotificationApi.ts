import { LingCatProto, Methods, type INotification } from 'lingcat-protocol'
import LingCatClient from './LingCatClient.ts'
import decodeOrThrow from './decodeOrThrow.ts'

export default class NotificationApi {
    static async list(client: LingCatClient, {
        access_token,
        limit,
        timeout,
    }: {
        access_token: string
        limit?: number
        timeout?: number
    }) {
        const response = decodeOrThrow<LingCatProto.methods.List_Notifications_Response>(
            LingCatProto.methods.List_Notifications_Response,
            (await client.invoke({
                method_id: Methods.List_Notifications_Request,
                data: LingCatProto.methods.List_Notifications_Request.encode({
                    accessToken: access_token,
                    limit,
                }).finish(),
                timeout,
            })).data,
        )
        return {
            notifications: response.notifications.map((item) => ({
                id: item.id,
                type: item.type,
                title: item.title,
                body: item.body,
                chat_id: item.chatId,
                message_id: item.messageId,
                created_at: Number(item.createdAt ?? 0),
                read_at: item.readAt == null ? undefined : Number(item.readAt),
            })) as INotification[],
            unreadCount: response.unreadCount ?? 0,
        }
    }

    static async markRead(client: LingCatClient, {
        access_token,
        ids,
        all,
        timeout,
    }: {
        access_token: string
        ids?: string[]
        all?: boolean
        timeout?: number
    }) {
        const response = decodeOrThrow<LingCatProto.methods.Mark_Notifications_Read_Response>(
            LingCatProto.methods.Mark_Notifications_Read_Response,
            (await client.invoke({
                method_id: Methods.Mark_Notifications_Read_Request,
                data: LingCatProto.methods.Mark_Notifications_Read_Request.encode({
                    accessToken: access_token,
                    ids,
                    all,
                }).finish(),
                timeout,
            })).data,
        )
        return response.unreadCount ?? 0
    }
}
