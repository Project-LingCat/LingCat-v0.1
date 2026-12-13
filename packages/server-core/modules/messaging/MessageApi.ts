import { Code, IMessageEntity, LingCatProto, Methods, Package } from "lingcat-protocol"
import type { ISendPackageFunction } from "../../core/realtime/ISendPackageFunction.ts"
import type ConnectionRegistry from "../../core/realtime/ConnectionRegistry.ts"
import TokenManager from "../../core/auth/TokenManager.ts"
import sendError from "../../core/realtime/sendError.ts"
import MessageDataBase from "../messaging/data/MessageDataBase.ts"
import { ChatDataBase, ChatSummaryDataBase, UserChatLinker } from "../chat/index.ts"
import { broadcastToUserClients } from "../../core/realtime/broadcaster.ts"

function protoEntityToIMessageEntity(
    proto: LingCatProto.classes.IMessageEntity.$Properties
): IMessageEntity {
    return {
        type: proto.type as IMessageEntity['type'],
        offset: proto.offset ?? 0,
        length: proto.length ?? 0,
        data: proto.data ?? undefined,
    }
}

function requestKeyFor(user_id: string, request_id: Uint8Array) {
    if (!request_id || request_id.length === 0) return undefined
    return user_id + ':' + Buffer.from(request_id).toString('hex')
}


export default class Api {
    static async onCall(sendPackage: ISendPackageFunction, mPackage: Package, connections: ConnectionRegistry) {
        switch (mPackage.method_id) {
case Methods.Send_Chat_Message_Request: {
                const data = LingCatProto.methods.Send_Chat_Message_Request.decode(mPackage.data)

                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id

                if (!await UserChatLinker.isUserChatLinked(user_id, data.chatId))
                    return sendError(sendPackage, mPackage.method_id, "用户不属于此对话", Code.Forbidden)

                if (await ChatDataBase.queryChatById(data.chatId) == null)
                    return sendError(sendPackage, mPackage.method_id, "对话不存在", Code.Not_Found)


                const time = Date.now()

                const entities = (data.entities ?? []).map(protoEntityToIMessageEntity)
                const clientMessageId = data.clientMessageId?.trim() || undefined
                const requestKey = clientMessageId
                    ? user_id + ':client:' + clientMessageId
                    : requestKeyFor(user_id, mPackage.request_id)

                const result = await MessageDataBase.addMessageResult({
                    text: data.text,
                    chat_id: data.chatId,
                    sender_user_id: user_id,
                    entities,
                    client_message_id: clientMessageId,
                    time,
                }, requestKey)
                const msg_id = result.id
                await UserChatLinker.setLastRead(user_id, data.chatId, msg_id)

                // 重试同一个请求时只返回原消息，不再广播一次
                if (result.created) {
                    const members = await UserChatLinker.queryUsersOfChat(data.chatId)
                    members.forEach((v) => broadcastToUserClients(connections, v, (func) => {
                        func(Package.encode({
                            method_id: Methods.Receive_Chat_Message_Event,
                            flags: 0,
                            data: LingCatProto.methods.Receive_Chat_Message_Event.encode({
                                msg: {
                                    text: data.text,
                                    chatId: data.chatId,
                                    senderUserId: user_id,
                                    time,
                                    id: msg_id,
                                    entities,
                                    clientMessageId,
                                }
                            }).finish()
                        }))
                    }))
                }

                sendPackage(Package.encode({
                    method_id: Methods.Send_Chat_Message_Response,
                    flags: 0,
                    data: LingCatProto.methods.Send_Chat_Message_Response.encode({
                        id: msg_id,
                    }).finish()
                }))
                break
            }
            /**
             * ===============================
             *          请求对话信息
             * ===============================
             */
case Methods.Get_Chat_Messages_Request: {
                const data = LingCatProto.methods.Get_Chat_Messages_Request.decode(mPackage.data)

                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id

                if (!await UserChatLinker.isUserChatLinked(user_id, data.chatId))
                    return sendError(sendPackage, mPackage.method_id, "用户不属于此对话", Code.Forbidden)

                const limit = data.limit || 20
                const msgs = await MessageDataBase.getMessages(data.chatId, {
                    after: data.after!,
                    before: data.before!,
                    limit: limit + 1,
                })
                const hasMore = msgs.length > limit
                const page = data.before != null ? msgs.slice(msgs.length - limit) : msgs.slice(0, limit)

                sendPackage(Package.encode({
                    method_id: Methods.Get_Chat_Messages_Response,
                    flags: 0,
                    data: LingCatProto.methods.Get_Chat_Messages_Response.encode({
                        messages: page.map((v) => ({
                            id: v.id,
                            chatId: v.chat_id,
                            senderUserId: v.sender_user_id,
                            text: v.text,
                            time: v.time,
                            system: v.system,
                            entities: v.entities ?? [],
                            editedAt: v.edited_at,
                            clientMessageId: v.client_message_id,
                            recalledAt: v.recalled_at,
                        })),
                        hasMore,
                        nextCursor: page.length ? page[page.length - 1].id : undefined,
                    }).finish()
                }))
                break
            }
case Methods.Search_Chat_Messages_Request: {
                const data = LingCatProto.methods.Search_Chat_Messages_Request.decode(mPackage.data)
                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id
                const chat_id = data.chatId || undefined
                const query = data.query?.trim() ?? ''
                if (!query) {
                    return sendPackage(Package.encode({
                        method_id: Methods.Search_Chat_Messages_Response,
                        flags: 0,
                        data: LingCatProto.methods.Search_Chat_Messages_Response.encode({
                            messages: [],
                            hasMore: false,
                        }).finish()
                    }))
                }
                if (query.length > 200) {
                    return sendError(sendPackage, mPackage.method_id, '搜索关键词过长', Code.Bad_Request)
                }
                if (chat_id && !await UserChatLinker.isUserChatLinked(user_id, chat_id)) {
                    return sendError(sendPackage, mPackage.method_id, '用户不属于此对话', Code.Forbidden)
                }

                const result = await MessageDataBase.search(user_id, query, {
                    chat_id,
                    limit: data.limit || 30,
                    offset: data.offset || 0,
                })
                sendPackage(Package.encode({
                    method_id: Methods.Search_Chat_Messages_Response,
                    flags: 0,
                    data: LingCatProto.methods.Search_Chat_Messages_Response.encode({
                        messages: result.messages.map((v) => ({
                            id: v.id,
                            chatId: v.chat_id,
                            senderUserId: v.sender_user_id,
                            text: v.text,
                            time: v.time,
                            system: v.system,
                            entities: v.entities ?? [],
                            editedAt: v.edited_at,
                            clientMessageId: v.client_message_id,
                            recalledAt: v.recalled_at,
                        })),
                        hasMore: result.hasMore,
                    }).finish()
                }))
                break
            }
            // 获取我的所有对话
case Methods.Edit_Chat_Message_Request: {
                const data = LingCatProto.methods.Edit_Chat_Message_Request.decode(mPackage.data)
                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id
            
                if (!await UserChatLinker.isUserChatLinked(user_id, data.chatId))
                    return sendError(sendPackage, mPackage.method_id, '用户不属于此对话', Code.Forbidden)
            
                const msgs = await MessageDataBase.getMessages(data.chatId, {
                    before: data.messageId + 1,
                    limit: 1,
                })
                const target = msgs.find((m) => m.id === data.messageId)
                if (!target) return sendError(sendPackage, mPackage.method_id, '消息不存在', Code.Not_Found)
            
                if (target.sender_user_id !== user_id)
                    return sendError(sendPackage, mPackage.method_id, '只能编辑自己发送的消息', Code.Forbidden)
                if (target.system)
                    return sendError(sendPackage, mPackage.method_id, '系统消息不可编辑', Code.Forbidden)
                if (target.recalled_at)
                    return sendError(sendPackage, mPackage.method_id, '消息已撤回', Code.Forbidden)
            
                // const EDIT_WINDOW_MS = 30 * 60 * 1000
                // if (Date.now() - target.time > EDIT_WINDOW_MS)
                //     return sendError(sendPackage, mPackage.method_id, '超过可编辑时间', Code.Forbidden)
            
                const entities = (data.entities ?? []).map((e) => ({
                    type: e.type,
                    offset: e.offset,
                    length: e.length,
                    data: e.data,
                }))
            
                await MessageDataBase.editText(data.chatId, data.messageId, data.text, entities.map(protoEntityToIMessageEntity))
            
                const editedAt = Date.now()
                ;(await UserChatLinker.queryUsersOfChat(data.chatId)).forEach((v) =>
                    broadcastToUserClients(connections, v, (func) => {
                        func(Package.encode({
                            method_id: Methods.Message_Edited_Event,
                            flags: 0,
                            data: LingCatProto.methods.Message_Edited_Event.encode({
                                id: data.messageId,
                                chatId: data.chatId,
                                text: data.text,
                                entities,
                                editedAt,
                            }).finish()
                        }))
                    })
                )
            
                sendPackage(Package.encode({
                    method_id: Methods.Edit_Chat_Message_Response,
                    flags: 0,
                    data: LingCatProto.methods.Edit_Chat_Message_Response.encode({}).finish()
                }))
                break
            }
            case Methods.Recall_Chat_Message_Request: {
                const data = LingCatProto.methods.Recall_Chat_Message_Request.decode(mPackage.data)
                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id

                if (!await UserChatLinker.isUserChatLinked(user_id, data.chatId))
                    return sendError(sendPackage, mPackage.method_id, '用户不属于此对话', Code.Forbidden)

                const msgs = await MessageDataBase.getMessages(data.chatId, {
                    before: data.messageId + 1,
                    limit: 1,
                })
                const target = msgs.find((m) => m.id === data.messageId)
                if (!target) return sendError(sendPackage, mPackage.method_id, '消息不存在', Code.Not_Found)
                if (target.system) return sendError(sendPackage, mPackage.method_id, '系统消息不可撤回', Code.Forbidden)
                if (target.sender_user_id !== user_id)
                    return sendError(sendPackage, mPackage.method_id, '只能撤回自己发送的消息', Code.Forbidden)

                if (!target.recalled_at) {
                    const recalledAt = Date.now()
                    await MessageDataBase.recall(data.chatId, data.messageId, recalledAt)
                    await ChatSummaryDataBase.markRecalled(data.chatId, data.messageId)
                    const members = await UserChatLinker.queryUsersOfChat(data.chatId)
                    members.forEach((v) => broadcastToUserClients(connections, v, (func) => {
                        func(Package.encode({
                            method_id: Methods.Message_Recalled_Event,
                            flags: 0,
                            data: LingCatProto.methods.Message_Recalled_Event.encode({
                                chatId: data.chatId,
                                messageId: data.messageId,
                                recalledAt,
                            }).finish()
                        }))
                        func(Package.encode({
                            method_id: Methods.Update_My_Chats_Event,
                            flags: 0,
                            data: LingCatProto.methods.Update_My_Chats_Event.encode({}).finish()
                        }))
                    }))
                }

                sendPackage(Package.encode({
                    method_id: Methods.Recall_Chat_Message_Response,
                    flags: 0,
                    data: LingCatProto.methods.Recall_Chat_Message_Response.encode({}).finish()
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
