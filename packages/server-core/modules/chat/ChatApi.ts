import { Code, IChat, LingCatProto, Methods, Package } from "lingcat-protocol"
import type { ISendPackageFunction } from "../../core/realtime/ISendPackageFunction.ts"
import type ConnectionRegistry from "../../core/realtime/ConnectionRegistry.ts"
import TokenManager from "../../core/auth/TokenManager.ts"
import UserChatLinker from "./data/UserChatLinker.ts"
import sendError from "../../core/realtime/sendError.ts"
import ChatDataBase from "./data/ChatDataBase.ts"
import ChatSummaryDataBase from "./data/ChatSummaryDataBase.ts"
import { UserDataBase } from "../users/index.ts"
import { broadcastToUserClients } from "../../core/realtime/broadcaster.ts"
import { IChatToProtoChat } from "./protoMapping.ts"


export default class Api {
    static async onCall(sendPackage: ISendPackageFunction, mPackage: Package, connections: ConnectionRegistry) {
        switch (mPackage.method_id) {
case Methods.Query_Chat_Info_Request: {
                const data = LingCatProto.methods.Query_Chat_Info_Request.decode(mPackage.data)

                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id

                const chat = await ChatDataBase.queryChatById(data.chatId)

                if (chat == null)
                    return sendError(sendPackage, mPackage.method_id, 'Chat doesn\'t exists', Code.Not_Found)

                const link = await UserChatLinker.queryUserChatLink(user_id, data.chatId)
                const isMember = !!link
                chat.favourited = !!link?.favorited_by_user

                const settings = JSON.parse(chat.settings)
                if (!isMember) {
                    /**
                     * 仅入群方式对非对话成员可见
                     */
                    chat.settings = JSON.stringify({
                        allow_join: settings.allow_join
                    })
                    chat.last_message_id = 0
                    chat.last_message_text = undefined
                    chat.last_message_time = 0
                } else {
                    const [summary] = await ChatSummaryDataBase.get([chat.id])
                    chat.last_message_id = summary?.last_message_id ?? 0
                    chat.last_message_time = summary?.last_message_time ?? 0
                    chat.unread_count = Math.max(0, chat.last_message_id - (link?.last_read_message_id ?? 0))
                }

                sendPackage(Package.encode({
                    method_id: Methods.Query_Chat_Info_Response,
                    flags: 0,
                    data: LingCatProto.methods.Query_Chat_Info_Response.encode({
                        info: await IChatToProtoChat(chat, user_id, isMember),
                    }).finish()
                }))
                break
            }
            /**
             * ===============================
             *          获取/创建私聊
             * ===============================
             */
            case Methods.Get_Or_Create_Private_Chat_Request: {
                const data = LingCatProto.methods.Get_Or_Create_Private_Chat_Request.decode(mPackage.data)

                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id

                const user = await UserDataBase.queryUserById(data.targetUserId)

                if (user == null)
                    return sendError(sendPackage, mPackage.method_id, 'User doesn\'t exists', Code.Not_Found)

                const chat_id = await ChatDataBase.createOrGetPrivate({
                    a: user_id,
                    b: user.id,
                })

                await UserChatLinker.linkUserAndChat(user_id, chat_id)
                await UserChatLinker.linkUserAndChat(user.id, chat_id)

                sendPackage(Package.encode({
                    method_id: Methods.Get_Or_Create_Private_Chat_Response,
                    flags: 0,
                    data: LingCatProto.methods.Get_Or_Create_Private_Chat_Response.encode({
                        chatId: chat_id,
                    }).finish()
                }))
                break
            }
            /**
             * ===============================
             *        从私聊获取用户 ID
             * ===============================
             */
            case Methods.Get_Another_User_From_Private_Chat_Request: {
                const data = LingCatProto.methods.Get_Another_User_From_Private_Chat_Request.decode(mPackage.data)

                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id

                const chat = await ChatDataBase.queryChatById(data.targetChatId)

                if (chat == null)
                    return sendError(sendPackage, mPackage.method_id, 'Chat doesn\'t exists', Code.Not_Found)

                if (chat.type != 'private')
                    return sendError(sendPackage, mPackage.method_id, 'Not a private chat', Code.Not_Found)

                sendPackage(Package.encode({
                    method_id: Methods.Get_Another_User_From_Private_Chat_Response,
                    flags: 0,
                    data: LingCatProto.methods.Get_Another_User_From_Private_Chat_Response.encode({
                        userId: await UserChatLinker.getAnotherUserInPrivateChat(chat.id, user_id)
                    }).finish()
                }))
                break
            }
            /**
             * ===============================
             *            获取消息
             * ===============================
             */
case Methods.Get_My_Chats_Request: {
                const data = LingCatProto.methods.Get_My_Chats_Request.decode(mPackage.data)
                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id
                const chats = await Promise.all((await UserChatLinker.queryChatsOfUser(user_id, {
                    limit: data.limit != undefined ? data.limit : 1000,
                    offset: data.offset || 0,
                })).map((c) => IChatToProtoChat(c, user_id, true)))
                sendPackage(Package.encode({
                    method_id: Methods.Get_My_Chats_Response,
                    flags: 0,
                    data: LingCatProto.methods.Get_My_Chats_Response.encode({
                        chats,
                    }).finish()
                }))
                break
            }
            // 获取我的收藏对话
            // Deprecated: 客户端改为从 Get_My_Chats 的 IChat.favourited 本地筛选；
            // 这里保留处理逻辑用于兼容旧客户端。
            case Methods.Get_My_Favourite_Chats_Request: {
                const data = LingCatProto.methods.Get_My_Favourite_Chats_Request.decode(mPackage.data)
                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id
                const chats = await UserChatLinker.queryFavouriteChatsOfUser(user_id, {
                    limit: data.limit || 1000,
                    offset: data.offset || 0,
                })
                sendPackage(Package.encode({
                    method_id: Methods.Get_My_Favourite_Chats_Response,
                    flags: 0,
                    data: LingCatProto.methods.Get_My_Favourite_Chats_Response.encode({
                        chats: await Promise.all(chats.map((c) => IChatToProtoChat(c, user_id, true))),
                    }).finish()
                }))
                break
            }
            case Methods.Set_Chat_Favourited_Request: {
                const data = LingCatProto.methods.Set_Chat_Favourited_Request.decode(mPackage.data)
                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id

                if (!await ChatDataBase.queryChatById(data.chatId)) {
                    return sendError(sendPackage, mPackage.method_id, 'Chat not found', Code.Not_Found);
                }

                if (!await UserChatLinker.isUserChatLinked(user_id, data.chatId)) {
                    return sendError(sendPackage, mPackage.method_id, 'You are not a member of this chat', Code.Forbidden);
                }

                await UserChatLinker.setUserChatFavourited(user_id, data.chatId, data.favourited)

                // 收藏状态变化后刷新该用户的所有客户端，让「全部 / 收藏」列表即时同步。
                broadcastToUserClients(connections, user_id, (func) => func(Package.encode({
                    method_id: Methods.Update_My_Chats_Event,
                    flags: 0,
                    data: LingCatProto.methods.Update_My_Chats_Event.encode({}).finish()
                })))

                sendPackage(Package.encode({
                    method_id: Methods.Set_Chat_Favourited_Response,
                    flags: 0,
                    data: LingCatProto.methods.Set_Chat_Favourited_Response.encode({}).finish()
                }))
                break
            }
            // 搜索我的对话
            case Methods.Search_My_Chats_Request: {
                const data = LingCatProto.methods.Search_My_Chats_Request.decode(mPackage.data)
                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id
                const chats = await UserChatLinker.searchChatsOfUser(user_id, data.keyword)
                // 如果指定了 limit，截断返回
                const limited = data.limit ? chats.slice(0, data.limit) : chats
                sendPackage(Package.encode({
                    method_id: Methods.Search_My_Chats_Response,
                    flags: 0,
                    data: LingCatProto.methods.Search_My_Chats_Response.encode({
                        chats: await Promise.all(limited.map((c) => IChatToProtoChat(c, user_id, true))),
                    }).finish()
                }))
                break
            }
            case Methods.Resolve_Chat_Identifier_Request: {
                const data = LingCatProto.methods.Resolve_Chat_Identifier_Request.decode(mPackage.data)
                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id
                const identifier = data.identifier.trim()
                if (!identifier) return sendError(sendPackage, mPackage.method_id, 'Identifier cannot be empty', Code.Bad_Request)

                let chat_id: string | null = null

                // 1. 尝试作为 chat_id 查找
                let chat = await ChatDataBase.queryChatById(identifier)
                if (chat) {
                    chat_id = chat.id
                }

                // 2. 如果没找到，尝试作为 chat_unique（群号）查找
                if (!chat_id) {
                    chat = await ChatDataBase.queryChatByUnique(identifier)
                    if (chat) {
                        chat_id = chat.id;
                    }
                }

                // 3. 如果仍没找到，尝试作为 username 或 user_id 处理（生成私聊）
                if (!chat_id) {
                    let targetUser = await UserDataBase.queryUserByUserName(identifier)
                    if (!targetUser) {
                        // 尝试作为 user_id 查找
                        targetUser = await UserDataBase.queryUserById(identifier)
                    }
                    if (targetUser) {
                        if (targetUser.id == user_id) {
                            chat_id = await ChatDataBase.createOrGetPrivate({ a: user_id, b: user_id })
                        } else {
                            chat_id = await ChatDataBase.createOrGetPrivate({ a: user_id, b: targetUser.id })
                        }
                        // 确保双方都在 UserChatLinker 中
                        await UserChatLinker.linkUserAndChat(user_id, chat_id)
                        await UserChatLinker.linkUserAndChat(targetUser.id, chat_id)
                    }
                }

                if (!chat_id) {
                    return sendError(sendPackage, mPackage.method_id, 'Cannot resolve identifier to any chat', Code.Not_Found);
                }

                /* if (!await UserChatLinker.isUserChatLinked(user_id, chat_id)) {
                    return sendError(sendPackage, mPackage.method_id, 'You are not a member of this chat', Code.Forbidden);
                } */

                sendPackage(Package.encode({
                    method_id: Methods.Resolve_Chat_Identifier_Response,
                    flags: 0,
                    data: LingCatProto.methods.Resolve_Chat_Identifier_Response.encode({
                        chatId: chat_id,
                    }).finish()
                }))
                break
            }
            /**
             * ===============================
             *           创建群组
             * ===============================
             */
            case Methods.Mark_Chat_Read_Request: {
                const data = LingCatProto.methods.Mark_Chat_Read_Request.decode(mPackage.data)
                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id
                if (!await UserChatLinker.isUserChatLinked(user_id, data.chatId))
                    return sendError(sendPackage, mPackage.method_id, 'You are not a member of this chat', Code.Forbidden)

                await UserChatLinker.setLastRead(user_id, data.chatId, data.messageId)
                broadcastToUserClients(connections, user_id, (send) => send(Package.encode({
                    method_id: Methods.Update_My_Chats_Event,
                    flags: 0,
                    data: LingCatProto.methods.Update_My_Chats_Event.encode({}).finish(),
                })))
                sendPackage(Package.encode({
                    method_id: Methods.Mark_Chat_Read_Response,
                    flags: 0,
                    data: LingCatProto.methods.Mark_Chat_Read_Response.encode({}).finish(),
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
