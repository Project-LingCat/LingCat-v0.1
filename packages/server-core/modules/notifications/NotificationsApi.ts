import { Code, LingCatProto, Methods, Package } from 'lingcat-protocol'
import type { ISendPackageFunction } from '../../core/realtime/ISendPackageFunction.ts'
import type ConnectionRegistry from '../../core/realtime/ConnectionRegistry.ts'
import TokenManager from '../../core/auth/TokenManager.ts'
import sendError from '../../core/realtime/sendError.ts'
import NotificationDataBase from './NotificationDataBase.ts'

export default class NotificationsApi {
    static async onCall(sendPackage: ISendPackageFunction, mPackage: Package, _connections: ConnectionRegistry) {
        switch (mPackage.method_id) {
            case Methods.List_Notifications_Request: {
                const data = LingCatProto.methods.List_Notifications_Request.decode(mPackage.data)
                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id
                const notifications = await NotificationDataBase.list(user_id, data.limit || 100)
                const unreadCount = await NotificationDataBase.unreadCount(user_id)

                sendPackage(Package.encode({
                    method_id: Methods.List_Notifications_Response,
                    flags: 0,
                    data: LingCatProto.methods.List_Notifications_Response.encode({
                        notifications: notifications.map((item) => ({
                            id: item.id,
                            type: item.type,
                            title: item.title ?? undefined,
                            body: item.body ?? undefined,
                            chatId: item.chat_id ?? undefined,
                            messageId: item.message_id ?? undefined,
                            createdAt: Number(item.created_at ?? 0),
                            readAt: item.read_at == null ? undefined : Number(item.read_at),
                        })),
                        unreadCount,
                    }).finish(),
                }))
                break
            }
            case Methods.Mark_Notifications_Read_Request: {
                const data = LingCatProto.methods.Mark_Notifications_Read_Request.decode(mPackage.data)
                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id
                if (!data.all && (data.ids ?? []).length === 0)
                    return sendError(sendPackage, mPackage.method_id, 'ids is required when all is false', Code.Bad_Request)

                const unreadCount = await NotificationDataBase.markRead(user_id, data.ids ?? [], !!data.all)
                sendPackage(Package.encode({
                    method_id: Methods.Mark_Notifications_Read_Response,
                    flags: 0,
                    data: LingCatProto.methods.Mark_Notifications_Read_Response.encode({ unreadCount }).finish(),
                }))
                break
            }
            default: {
                return false
            }
        }
        return true
    }
}
