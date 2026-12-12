import { AvailableChatSettings, Code, IChatAdmin, IChatSettings, IUser, LingCatProto, Methods, Package } from "lingcat-protocol"
import type { ISendPackageFunction } from "../../core/realtime/ISendPackageFunction.ts"
import type ConnectionRegistry from "../../core/realtime/ConnectionRegistry.ts"
import TokenManager from "../../core/auth/TokenManager.ts"
import UserChatLinker from "../chat/data/UserChatLinker.ts"
import sendError from "../../core/realtime/sendError.ts"
import ChatDataBase from "../chat/data/ChatDataBase.ts"
import GroupDataBase from "./data/GroupDataBase.ts"
import UserDataBase from "../users/data/UserDataBase.ts"
import ChatAdminLinker from "./data/ChatAdminLinker.ts"
import FileManager from "../media/data/FileManager.ts"
import MessageDataBase from "../messaging/data/MessageDataBase.ts"
import { broadcastToUserClients } from "../../core/realtime/broadcaster.ts"
import { IChatAdminToProtoAdmin, IUserToProtoUser } from "../chat/protoMapping.ts"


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

                // 加入对话
                await UserChatLinker.linkUserAndChat(user_id, chat.id)

                const time = Date.now()
                const msg = (await UserDataBase.queryUserById(user_id))?.nickname + " 加入了对话"
                const msg_id = await MessageDataBase.addMessage({
                    text: msg,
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
                                    text: msg,
                                    chatId: data.chatId,
                                    system: true,
                                    time: time,
                                    id: msg_id,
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
