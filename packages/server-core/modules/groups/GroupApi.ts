import { AvailableChatSettings, Code, IChatAdmin, IChatSettings, IUser, LingCatProto, Methods, Package } from "lingcat-protocol"
import type { ISendPackageFunction } from "../../core/realtime/ISendPackageFunction.ts"
import type ConnectionRegistry from "../../core/realtime/ConnectionRegistry.ts"
import TokenManager from "../../core/auth/TokenManager.ts"
import sendError from "../../core/realtime/sendError.ts"
import { ChatDataBase, UserChatLinker } from "../chat/index.ts"
import GroupDataBase from "./data/GroupDataBase.ts"
import { UserDataBase } from "../users/index.ts"
import ChatAdminLinker from "./data/ChatAdminLinker.ts"
import JoinRequestDataBase from "./data/JoinRequestDataBase.ts"
import { FileManager } from "../media/index.ts"
import { MessageDataBase } from "../messaging/index.ts"
import { broadcastToUserClients } from "../../core/realtime/broadcaster.ts"
import { IChatAdminToProtoAdmin, IUserToProtoUser } from "../chat/protoMapping.ts"
import { NotificationService } from "../notifications/index.ts"


async function approversOf(chat_id: string) {
    const admins = await ChatAdminLinker.queryAdminsOfChat(chat_id)
    return admins.filter(admin => {
        if (admin.role === 'owner') return true
        try { return JSON.parse(admin.permissions || '{}').approve === true } catch { return false }
    })
}

function broadcastChanged(connections: ConnectionRegistry, chat_id: string, users: { id: string }[]) {
    for (const user of users) {
        broadcastToUserClients(connections, user.id, func => func(Package.encode({
            method_id: Methods.Join_Requests_Changed_Event,
            flags: 0,
            data: LingCatProto.methods.Join_Requests_Changed_Event.encode({ chatId: chat_id }).finish()
        })))
    }
}

function broadcastReviewed(connections: ConnectionRegistry, user_id: string, request_id: string, chat_id: string, approved: boolean) {
    broadcastToUserClients(connections, user_id, func => func(Package.encode({
        method_id: Methods.Join_Request_Reviewed_Event,
        flags: 0,
        data: LingCatProto.methods.Join_Request_Reviewed_Event.encode({
            requestId: request_id,
            chatId: chat_id,
            approved,
        }).finish()
    })))
}

function joinMessage(nickname: string, user_id: string) {
    return {
        text: `@${nickname} 加入了对话`,
        entities: [{
            type: 'user_mention' as const,
            offset: 0,
            length: 1 + nickname.length,
            data: user_id,
        }],
    }
}

export default class Api {
    static async onCall(sendPackage: ISendPackageFunction, mPackage: Package, connections: ConnectionRegistry) {
        switch (mPackage.method_id) {
case Methods.Create_Group_Request: {
                const data = LingCatProto.methods.Create_Group_Request.decode(mPackage.data)
                const creator_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id

                if (!data.title || data.title.trim() === '') {
                    return sendError(sendPackage, mPackage.method_id, 'Group title cannot be empty', Code.Bad_Request)
                }

                const chat_id = await ChatDataBase.createGroup({
                    title: data.title.trim(),
                    unique: data.unique || undefined,
                })
                await GroupDataBase.create({
                    id: chat_id,
                    chat_id,
                    name: data.title.trim(),
                    owner_id: creator_id,
                })

                await UserChatLinker.linkUserAndChat(creator_id, chat_id)
                await ChatAdminLinker.addAdmin(chat_id, creator_id, 'owner')

                const time = Date.now()
                const msg_id = await MessageDataBase.addMessage({
                    text: '群组已被创建',
                    chat_id: chat_id,
                    system: true,
                    time,
                })

                broadcastToUserClients(connections, creator_id, (func) => func(Package.encode({
                    method_id: Methods.Update_My_Chats_Event,
                    flags: 0,
                    data: LingCatProto.methods.Update_My_Chats_Event.encode({}).finish()
                })))

                sendPackage(Package.encode({
                    method_id: Methods.Create_Group_Response,
                    flags: 0,
                    data: LingCatProto.methods.Create_Group_Response.encode({
                        chatId: chat_id,
                    }).finish()
                }))
                break
            }
            case Methods.Join_Chat_Request: {
                const data = LingCatProto.methods.Join_Chat_Request.decode(mPackage.data)
                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id
                const chat = await ChatDataBase.queryChatById(data.chatId)
                if (!chat) return sendError(sendPackage, mPackage.method_id, 'Chat not found', Code.Not_Found)
                if (chat.type != 'group') return sendError(sendPackage, mPackage.method_id, 'Chat type is not group', Code.Bad_Request)

                if (await UserChatLinker.isUserChatLinked(user_id, chat.id)) {
                    sendPackage(Package.encode({
                        method_id: Methods.Join_Chat_Response,
                        flags: 0,
                        data: LingCatProto.methods.Join_Chat_Response.encode({
                            pendingApproval: false,
                        }).finish()
                    }))
                    break
                }

                const settings = JSON.parse(chat.settings || '{}') as IChatSettings

                // 判断入群方式
                if (!settings.allow_join) {
                    return sendError(sendPackage, mPackage.method_id, 'Cannot join this group', Code.Forbidden)
                }

                if (settings.join_approval) {
                    const request = await JoinRequestDataBase.submit(chat.id, user_id, data.answer?.trim() || null)
                    const nickname = (await UserDataBase.queryUserById(user_id))?.nickname ?? user_id
                    const title = chat.title || chat.chat_unique || chat.id
                    const approvers = await approversOf(chat.id)
                    await Promise.all(approvers.map(admin => NotificationService.create(
                        admin.id,
                        'join_request',
                        '入群申请',
                        `${nickname} 申请加入「${title}」`,
                        chat.id,
                    )))
                    broadcastChanged(connections, chat.id, approvers)
                    sendPackage(Package.encode({
                        method_id: Methods.Join_Chat_Response,
                        flags: 0,
                        data: LingCatProto.methods.Join_Chat_Response.encode({
                            pendingApproval: true,
                        }).finish()
                    }))
                    break
                }

                // 加入对话；如果之前遗留过待审批申请，一并结束掉。
                await UserChatLinker.linkUserAndChat(user_id, chat.id)
                const pending = await JoinRequestDataBase.get(chat.id, user_id)
                if (pending?.status === 'pending') await JoinRequestDataBase.review(pending.id, 'approved', user_id)

                const time = Date.now()
                const nickname = (await UserDataBase.queryUserById(user_id))?.nickname ?? user_id
                const msg = joinMessage(nickname, user_id)
                const msg_id = await MessageDataBase.addMessage({
                    ...msg,
                    chat_id: data.chatId,
                    system: true,
                    time,
                })

                    ; (await UserChatLinker.queryUsersOfChat(data.chatId)).forEach((v) => broadcastToUserClients(connections, v, (func) => {
                        func(Package.encode({
                            method_id: Methods.Receive_Chat_Message_Event,
                            flags: 0,
                            data: LingCatProto.methods.Receive_Chat_Message_Event.encode({
                                msg: {
                                    text: msg.text,
                                    chatId: data.chatId,
                                    system: true,
                                    time: time,
                                    id: msg_id,
                                    entities: msg.entities,
                                }
                            }).finish()
                        }))
                    }))

                sendPackage(Package.encode({
                    method_id: Methods.Join_Chat_Response,
                    flags: 0,
                    data: LingCatProto.methods.Join_Chat_Response.encode({}).finish()
                }))
                break
            }
            case Methods.List_Join_Requests_Request: {
                const data = LingCatProto.methods.List_Join_Requests_Request.decode(mPackage.data)
                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id
                const chat = await ChatDataBase.queryChatById(data.chatId)
                if (!chat) return sendError(sendPackage, mPackage.method_id, 'Chat not found', Code.Not_Found)

                if (!await ChatAdminLinker.checkAdminPermission(chat.id, user_id, 'approve')) {
                    return sendError(sendPackage, mPackage.method_id, 'Permission denied', Code.Forbidden)
                }

                const requests = await JoinRequestDataBase.listPending(chat.id, data.limit || 100)
                sendPackage(Package.encode({
                    method_id: Methods.List_Join_Requests_Response,
                    flags: 0,
                    data: LingCatProto.methods.List_Join_Requests_Response.encode({
                        requests: requests.map(request => ({
                            id: request.id,
                            chatId: request.chat_id,
                            userId: request.user_id,
                            answer: request.answer ?? undefined,
                            status: request.status,
                            createdAt: request.created_at,
                            reviewedAt: request.reviewed_at ?? undefined,
                            reviewedBy: request.reviewed_by ?? undefined,
                        })),
                    }).finish()
                }))
                break
            }
            case Methods.Review_Join_Request_Request: {
                const data = LingCatProto.methods.Review_Join_Request_Request.decode(mPackage.data)
                const operator_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id
                const request = await JoinRequestDataBase.getById(data.requestId)
                if (!request) return sendError(sendPackage, mPackage.method_id, 'Join request not found', Code.Not_Found)

                const chat = await ChatDataBase.queryChatById(request.chat_id)
                if (!chat) return sendError(sendPackage, mPackage.method_id, 'Chat not found', Code.Not_Found)
                if (chat.type !== 'group') return sendError(sendPackage, mPackage.method_id, 'Chat type is not group', Code.Bad_Request)
                if (!await ChatAdminLinker.checkAdminPermission(chat.id, operator_id, 'approve')) {
                    return sendError(sendPackage, mPackage.method_id, 'Permission denied', Code.Forbidden)
                }
                if (request.status !== 'pending') {
                    return sendError(sendPackage, mPackage.method_id, 'Join request already reviewed', Code.Bad_Request)
                }

                const title = chat.title || chat.chat_unique || chat.id
                const approvers = await approversOf(chat.id)
                if (data.approve) {
                    if (!await UserChatLinker.isUserChatLinked(request.user_id, chat.id)) {
                        await UserChatLinker.linkUserAndChat(request.user_id, chat.id)
                        const nickname = (await UserDataBase.queryUserById(request.user_id))?.nickname ?? request.user_id
                        const msg = joinMessage(nickname, request.user_id)
                        const time = Date.now()
                        const msg_id = await MessageDataBase.addMessage({
                            ...msg,
                            chat_id: chat.id,
                            system: true,
                            time,
                        })
                        const members = await UserChatLinker.queryUsersOfChat(chat.id)
                        members.forEach(member => broadcastToUserClients(connections, member, func => func(Package.encode({
                            method_id: Methods.Receive_Chat_Message_Event,
                            flags: 0,
                            data: LingCatProto.methods.Receive_Chat_Message_Event.encode({
                                msg: {
                                    text: msg.text,
                                    chatId: chat.id,
                                    system: true,
                                    time,
                                    id: msg_id,
                                    entities: msg.entities,
                                }
                            }).finish()
                        }))))
                        members.forEach(member => broadcastToUserClients(connections, member, func => func(Package.encode({
                            method_id: Methods.Update_My_Chats_Event,
                            flags: 0,
                            data: LingCatProto.methods.Update_My_Chats_Event.encode({}).finish()
                        }))))
                    }
                    await JoinRequestDataBase.review(request.id, 'approved', operator_id)
                    await NotificationService.create(
                        request.user_id,
                        'join_result',
                        '入群申请已通过',
                        `你已加入「${title}」`,
                        chat.id,
                    )
                    broadcastReviewed(connections, request.user_id, request.id, chat.id, true)
                } else {
                    await JoinRequestDataBase.review(request.id, 'rejected', operator_id)
                    await NotificationService.create(
                        request.user_id,
                        'join_result',
                        '入群申请被拒绝',
                        `「${title}」的管理员拒绝了你的加入申请`,
                        chat.id,
                    )
                    broadcastReviewed(connections, request.user_id, request.id, chat.id, false)
                }
                broadcastChanged(connections, chat.id, approvers)

                sendPackage(Package.encode({
                    method_id: Methods.Review_Join_Request_Response,
                    flags: 0,
                    data: LingCatProto.methods.Review_Join_Request_Response.encode({
                        approved: data.approve,
                    }).finish()
                }))
                break
            }
            case Methods.Remove_Chat_Member_Request: {
                const data = LingCatProto.methods.Remove_Chat_Member_Request.decode(mPackage.data)
                const operator_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id
                const chat = await ChatDataBase.queryChatById(data.chatId)
                if (!chat) return sendError(sendPackage, mPackage.method_id, 'Chat not found', Code.Not_Found)

                if (!await ChatAdminLinker.checkAdminPermission(chat.id, operator_id, 'kick')) {
                    return sendError(sendPackage, mPackage.method_id, 'Permission denied', Code.Forbidden)
                }

                if (await ChatAdminLinker.isOwner(chat.id, data.targetUserId)) {
                    return sendError(sendPackage, mPackage.method_id, 'Cannot remove the group owner', Code.Forbidden)
                }

                if (!await ChatAdminLinker.isOwner(chat.id, operator_id) && await ChatAdminLinker.isAdmin(chat.id, data.targetUserId)) {
                    return sendError(sendPackage, mPackage.method_id, 'Cannot remove the group admin', Code.Forbidden)
                }

                if (data.targetUserId == operator_id) {
                    return sendError(sendPackage, mPackage.method_id, 'Cannot remove yourself', Code.Forbidden)
                }

                if (!await UserChatLinker.isUserChatLinked(data.targetUserId, chat.id)) {
                    return sendError(sendPackage, mPackage.method_id, 'User is not in the chat', Code.Not_Found)
                }

                await UserChatLinker.unlinkUserAndChat(data.targetUserId, chat.id)
                await ChatAdminLinker.removeAdmin(chat.id, data.targetUserId)

                sendPackage(Package.encode({
                    method_id: Methods.Remove_Chat_Member_Response,
                    flags: 0,
                    data: LingCatProto.methods.Remove_Chat_Member_Response.encode({}).finish()
                }))
                break
            }
            case Methods.Update_Chat_Settings_Request: {
                const data = LingCatProto.methods.Update_Chat_Settings_Request.decode(mPackage.data)
                const operator_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id
                const chat = await ChatDataBase.queryChatById(data.chatId)
                if (!chat) return sendError(sendPackage, mPackage.method_id, 'Chat not found', Code.Not_Found)

                if (!await ChatAdminLinker.checkAdminPermission(chat.id, operator_id, 'edit_settings')) {
                    return sendError(sendPackage, mPackage.method_id, 'Permission denied', Code.Forbidden)
                }

                const settings = JSON.parse(chat.settings || '{}')

                const applySettings = JSON.parse(data.settings)
                Object.keys(applySettings).forEach((k) => {
                    if (AvailableChatSettings[k])
                        settings[k] = applySettings[k]
                })

                await ChatDataBase.updateSettings(chat.id, settings)

                sendPackage(Package.encode({
                    method_id: Methods.Update_Chat_Settings_Response,
                    flags: 0,
                    data: LingCatProto.methods.Update_Chat_Settings_Response.encode({}).finish()
                }))
                break
            }
            case Methods.Update_Chat_Profile_Request: {
                const data = LingCatProto.methods.Update_Chat_Profile_Request.decode(mPackage.data)
                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id
                const chat = await ChatDataBase.queryChatById(data.chatId)
                if (!chat) {
                    return sendError(sendPackage, mPackage.method_id, 'Chat not found', Code.Not_Found)
                }

                if (chat.type == 'private') {
                    return sendError(sendPackage, mPackage.method_id, 'Private chats cannot update profile', Code.Forbidden)
                }

                if (!await ChatAdminLinker.checkAdminPermission(chat.id, user_id, 'edit_info')) {
                    return sendError(sendPackage, mPackage.method_id, 'Permission denied', Code.Forbidden)
                }

                if (data.avatarFileHash != '' && data.avatarFileHash) {
                    if (await FileManager.queryFileByHash(data.avatarFileHash) == null) {
                        return sendError(sendPackage, mPackage.method_id, 'File does not exist', Code.Not_Found)
                    }
                    await ChatDataBase.updateAvatarFileHash(chat.id, data.avatarFileHash)
                }

                if (data.title) {
                    await ChatDataBase.updateTitle(chat.id, data.title.trim())
                    await GroupDataBase.updateName(chat.id, data.title.trim())
                }
                if (data.unique) {
                    await ChatDataBase.updateUnique(chat.id, data.unique.trim())
                }
                if (data.description) {
                    await ChatDataBase.updateDescription(chat.id, data.description)
                }

                sendPackage(Package.encode({
                    method_id: Methods.Update_Chat_Profile_Response,
                    flags: 0,
                    data: LingCatProto.methods.Update_Chat_Profile_Response.encode({}).finish()
                }))
                break
            }
            /**
             * ===============================
             *        获取群管理员列表
             * ===============================
             */
            case Methods.Get_Chat_Admins_Request: {
                const data = LingCatProto.methods.Get_Chat_Admins_Request.decode(mPackage.data);
                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id;
                const chat = await ChatDataBase.queryChatById(data.chatId);
                if (!chat) {
                    return sendError(sendPackage, mPackage.method_id, 'Chat not found', Code.Not_Found);
                }

                if (!await UserChatLinker.isUserChatLinked(user_id, chat.id)) {
                    return sendError(sendPackage, mPackage.method_id, 'You are not a member of this chat', Code.Forbidden);
                }

                const admins = await ChatAdminLinker.queryAdminsOfChat(chat.id)
                const adminInfos = admins.map(admin => IChatAdminToProtoAdmin(admin))

                sendPackage(Package.encode({
                    method_id: Methods.Get_Chat_Admins_Response,
                    flags: 0,
                    data: LingCatProto.methods.Get_Chat_Admins_Response.encode({
                        admins: adminInfos,
                    }).finish()
                }));
                break;
            }

            /**
             * ===============================
             *        获取群成员列表
             * ===============================
             */
            case Methods.Get_Chat_Members_Request: {
                const data = LingCatProto.methods.Get_Chat_Members_Request.decode(mPackage.data)
                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id
                const chat = await ChatDataBase.queryChatById(data.chatId)
                if (!chat) {
                    return sendError(sendPackage, mPackage.method_id, 'Chat not found', Code.Not_Found)
                }

                if (!await UserChatLinker.isUserChatLinked(user_id, chat.id)) {
                    return sendError(sendPackage, mPackage.method_id, 'You are not a member of this chat', Code.Forbidden)
                }

                const memberIds = await UserChatLinker.queryUsersOfChat(chat.id)

                sendPackage(Package.encode({
                    method_id: Methods.Get_Chat_Members_Response,
                    flags: 0,
                    data: LingCatProto.methods.Get_Chat_Members_Response.encode({
                        members: (await UserDataBase.queryUsersByIds(memberIds)).map((v) => IUserToProtoUser(v)),
                    }).finish()
                }))
                break
            }
            /**
             * 添加管理员
             */
            case Methods.Add_Chat_Admin_Request: {
                const data = LingCatProto.methods.Add_Chat_Admin_Request.decode(mPackage.data)
                const operator_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id
                const chat = await ChatDataBase.queryChatById(data.chatId)
                if (!chat) return sendError(sendPackage, mPackage.method_id, 'Chat not found', Code.Not_Found)

                if (!await ChatAdminLinker.isOwner(chat.id, operator_id)) {
                    return sendError(sendPackage, mPackage.method_id, 'Only the group owner can add admins', Code.Forbidden)
                }

                if (data.targetUserId === operator_id) {
                    return sendError(sendPackage, mPackage.method_id, 'Cannot add yourself as admin', Code.Forbidden)
                }

                if (!await UserChatLinker.isUserChatLinked(data.targetUserId, chat.id)) {
                    return sendError(sendPackage, mPackage.method_id, 'User is not a member of this chat', Code.Not_Found)
                }

                if (await ChatAdminLinker.isAdmin(chat.id, data.targetUserId)) {
                    return sendPackage(Package.encode({
                        method_id: Methods.Add_Chat_Admin_Response,
                        flags: 0,
                        data: LingCatProto.methods.Add_Chat_Admin_Response.encode({}).finish()
                    }))
                }

                let permissions = '{}'
                if (data.permissions) {
                    try {
                        JSON.parse(data.permissions)
                        permissions = data.permissions
                    } catch {
                        return sendError(sendPackage, mPackage.method_id, 'Invalid permissions JSON', Code.Bad_Request)
                    }
                }

                await ChatAdminLinker.addAdmin(chat.id, data.targetUserId, 'admin')
                await ChatAdminLinker.updateAdminPermissions(chat.id, data.targetUserId, permissions)

                sendPackage(Package.encode({
                    method_id: Methods.Add_Chat_Admin_Response,
                    flags: 0,
                    data: LingCatProto.methods.Add_Chat_Admin_Response.encode({}).finish()
                }))
                break
            }
            /**
             * 修改管理员权限
             */
            case Methods.Edit_Chat_Admin_Permissions_Request: {
                const data = LingCatProto.methods.Edit_Chat_Admin_Permissions_Request.decode(mPackage.data)
                const operator_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id
                const chat = await ChatDataBase.queryChatById(data.chatId)
                if (!chat) return sendError(sendPackage, mPackage.method_id, 'Chat not found', Code.Not_Found)

                // 只有群主或拥有 manage_admins 权限的管理员可以编辑
                if (!await ChatAdminLinker.isOwner(chat.id, operator_id) /* &&
                    !await ChatAdminLinker.checkAdminPermission(chat.id, operator_id, 'manage_admins') */) {
                    return sendError(sendPackage, mPackage.method_id, 'Permission denied', Code.Forbidden)
                }

                // 不能修改群主自己的权限
                if (await ChatAdminLinker.isOwner(chat.id, data.targetUserId)) {
                    return sendError(sendPackage, mPackage.method_id, 'Cannot edit the group owner\'s permissions', Code.Forbidden)
                }

                // 检查目标是否是管理员
                if (!await ChatAdminLinker.isAdmin(chat.id, data.targetUserId)) {
                    return sendError(sendPackage, mPackage.method_id, 'User is not an admin', Code.Not_Found)
                }

                // 验证权限 JSON
                try {
                    JSON.parse(data.permissions)
                } catch {
                    return sendError(sendPackage, mPackage.method_id, 'Invalid permissions JSON', Code.Bad_Request);
                }

                await ChatAdminLinker.updateAdminPermissions(chat.id, data.targetUserId, data.permissions)

                sendPackage(Package.encode({
                    method_id: Methods.Edit_Chat_Admin_Permissions_Response,
                    flags: 0,
                    data: LingCatProto.methods.Edit_Chat_Admin_Permissions_Response.encode({}).finish()
                }))
                break
            }
            /**
             * 删除管理员
             */
            case Methods.Remove_Chat_Admin_Request: {
                const data = LingCatProto.methods.Remove_Chat_Admin_Request.decode(mPackage.data)
                const operator_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id
                const chat = await ChatDataBase.queryChatById(data.chatId)
                if (!chat) return sendError(sendPackage, mPackage.method_id, 'Chat not found', Code.Not_Found)

                // 只有群主或拥有 manage_admins 权限的管理员可以移除管理员
                if (!await ChatAdminLinker.isOwner(chat.id, operator_id)/*  &&
                    !await ChatAdminLinker.checkAdminPermission(chat.id, operator_id, 'manage_admins') */) {
                    return sendError(sendPackage, mPackage.method_id, 'Permission denied', Code.Forbidden)
                }

                // 不能移除群主
                if (await ChatAdminLinker.isOwner(chat.id, data.targetUserId)) {
                    return sendError(sendPackage, mPackage.method_id, 'Cannot remove the group owner', Code.Forbidden)
                }

                // 不能移除自己（除非是群主移除自己，但群主已经是 owner，上面拦住了）
                if (data.targetUserId === operator_id) {
                    return sendError(sendPackage, mPackage.method_id, 'Cannot remove yourself as admin', Code.Forbidden)
                }

                // 检查目标是否是管理员
                if (!await ChatAdminLinker.isAdmin(chat.id, data.targetUserId)) {
                    return sendError(sendPackage, mPackage.method_id, 'User is not an admin', Code.Not_Found)
                }

                await ChatAdminLinker.removeAdmin(chat.id, data.targetUserId)

                sendPackage(Package.encode({
                    method_id: Methods.Remove_Chat_Admin_Response,
                    flags: 0,
                    data: LingCatProto.methods.Remove_Chat_Admin_Response.encode({}).finish()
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
