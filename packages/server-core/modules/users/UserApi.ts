import { Code, LingCatProto, Methods, Package } from 'lingcat-protocol'
import type { ISendPackageFunction } from '../../core/realtime/ISendPackageFunction.ts'
import type ConnectionRegistry from '../../core/realtime/ConnectionRegistry.ts'
import UserDataBase from './data/UserDataBase.ts'
import TokenManager from '../../core/auth/TokenManager.ts'
import FileManager from '../media/data/FileManager.ts'
import sendError from '../../core/realtime/sendError.ts'
import ChatDataBase from '../chat/data/ChatDataBase.ts'
import UserChatLinker from '../chat/data/UserChatLinker.ts'
import UserRemarkDataBase from './data/UserRemarkDataBase.ts'
import DeviceSessionDataBase from './data/DeviceSessionDataBase.ts'
import { broadcastToUserClients } from '../../core/realtime/broadcaster.ts'

export default class UserApi {
    static async onCall(sendPackage: ISendPackageFunction, mPackage: Package, connections: ConnectionRegistry) {
        switch (mPackage.method_id) {
            /**
             * ===============================
             *             注册请求
             * ===============================
             */
            case Methods.User_Registration_Request: {
                const { username, password, nickname } = LingCatProto.methods.User_Registration_Request.decode(mPackage.data)

                if (password.trim() == '')
                    sendError(sendPackage, mPackage.method_id, 'Password should not be empty.')
                else
                    sendPackage(Package.encode({
                        method_id: Methods.User_Registration_Response,
                        flags: 0,
                        data: LingCatProto.methods.User_Registration_Response.encode({
                            id: await UserDataBase.createUser({
                                username,
                                nickname,
                                password,
                            })
                        }).finish(),
                    }))

                break
            }
            /**
             * ===============================
             *             登录请求
             * ===============================
             */
            case Methods.User_Login_Request: {
                const { account, password } = LingCatProto.methods.User_Login_Request.decode(mPackage.data)

                const mUser = await UserDataBase.queryUserByAccount(account)
                if (mUser == null)
                    return sendError(sendPackage, mPackage.method_id, 'User doesn\'t exists', Code.Not_Found)
                if (mUser?.password != UserDataBase.hashifyPassword(password))
                    return sendError(sendPackage, mPackage.method_id, 'Password or account is not match.', Code.Bad_Request)

                const token = TokenManager.signAccessTokenForUser(mUser!.id)

                sendPackage(Package.encode({
                    method_id: Methods.User_Login_Response,
                    flags: 0,
                    data: LingCatProto.methods.User_Login_Response.encode({
                        accessToken: token
                    }).finish(),
                }))

                break
            }
            /**
             * ===============================
             *        创建设备会话
             * ===============================
             */
            case Methods.Create_Session_Request: {
                const data = LingCatProto.methods.Create_Session_Request.decode(mPackage.data)
                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id
                if (!data.sessionId || data.sessionId.trim() === '')
                    return sendError(sendPackage, mPackage.method_id, 'Session id should be provided', Code.Bad_Request)

                const tokens = await TokenManager.createSession(
                    user_id,
                    data.sessionId,
                    data.deviceId || undefined,
                    data.deviceName || undefined,
                )

                sendPackage(Package.encode({
                    method_id: Methods.Create_Session_Response,
                    flags: 0,
                    data: LingCatProto.methods.Create_Session_Response.encode({
                        sessionId: tokens.sessionId,
                        deviceId: tokens.deviceId ?? undefined,
                        refreshToken: tokens.refreshToken,
                        expiresAt: tokens.expiresAt,
                        accessToken: tokens.accessToken,
                        accessExpiresAt: tokens.accessExpiresAt,
                    }).finish()
                }))
                break
            }
            /**
             * ===============================
             *          刷新访问令牌
             * ===============================
             */
            case Methods.Refresh_Token_Request: {
                const data = LingCatProto.methods.Refresh_Token_Request.decode(mPackage.data)
                if (!data.refreshToken)
                    return sendError(sendPackage, mPackage.method_id, 'Refresh token should be provided', Code.Bad_Request)

                const tokens = await TokenManager.refreshSession(data.refreshToken)
                sendPackage(Package.encode({
                    method_id: Methods.Refresh_Token_Response,
                    flags: 0,
                    data: LingCatProto.methods.Refresh_Token_Response.encode({
                        accessToken: tokens.accessToken,
                        refreshToken: tokens.refreshToken,
                        sessionId: tokens.sessionId,
                        deviceId: tokens.deviceId ?? undefined,
                        expiresAt: tokens.expiresAt,
                        accessExpiresAt: tokens.accessExpiresAt,
                    }).finish()
                }))
                break
            }
            /**
             * ===============================
             *        列出登录设备
             * ===============================
             */
            case Methods.List_Sessions_Request: {
                const data = LingCatProto.methods.List_Sessions_Request.decode(mPackage.data)
                const token = await TokenManager.verifyAccessToken(data.accessToken)
                const sessions = await DeviceSessionDataBase.listByUser(token.user_id)
                sendPackage(Package.encode({
                    method_id: Methods.List_Sessions_Response,
                    flags: 0,
                    data: LingCatProto.methods.List_Sessions_Response.encode({
                        sessions: sessions.map((s: any) => ({
                            sessionId: s.session_id,
                            deviceId: s.device_id ?? undefined,
                            deviceName: s.device_name ?? undefined,
                            createdAt: Number(s.created_at ?? 0),
                            lastSeenAt: Number(s.last_seen_at ?? 0),
                            current: s.session_id === token.session_id,
                        })),
                    }).finish()
                }))
                break
            }
            /**
             * ===============================
             *        撤销指定登录设备
             * ===============================
             */
            case Methods.Revoke_Session_Request: {
                const data = LingCatProto.methods.Revoke_Session_Request.decode(mPackage.data)
                const token = await TokenManager.verifyAccessToken(data.accessToken)
                const session = await DeviceSessionDataBase.getSession(data.sessionId)
                if (!session || session.user_id !== token.user_id)
                    return sendError(sendPackage, mPackage.method_id, 'Session not found', Code.Not_Found)

                await TokenManager.revokeSession(data.sessionId)
                const revokingCurrent = data.sessionId === token.session_id
                if (!revokingCurrent) connections.disconnectSession(token.user_id, data.sessionId)
                sendPackage(Package.encode({
                    method_id: Methods.Revoke_Session_Response,
                    flags: 0,
                    data: LingCatProto.methods.Revoke_Session_Response.encode({}).finish()
                }))
                if (revokingCurrent) setTimeout(() => connections.disconnectSession(token.user_id, data.sessionId), 50)
                break
            }
            /**
             * ===============================
             *            当前会话登出
             * ===============================
             */
            case Methods.Logout_Request: {
                const data = LingCatProto.methods.Logout_Request.decode(mPackage.data)
                const token = await TokenManager.verifyAccessToken(data.accessToken)
                if (token.session_id) {
                    await TokenManager.revokeSession(token.session_id)
                    setTimeout(() => connections.disconnectSession(token.user_id, token.session_id!), 50)
                }
                sendPackage(Package.encode({
                    method_id: Methods.Logout_Response,
                    flags: 0,
                    data: LingCatProto.methods.Logout_Response.encode({}).finish()
                }))
                break
            }
            /**
             * ===============================
             *          请求用户信息
             * ===============================
             */
            case Methods.Query_User_Info_Request: {
                const data = LingCatProto.methods.Query_User_Info_Request.decode(mPackage.data)

                await TokenManager.verifyAccessToken(data.accessToken)

                const user = await UserDataBase.queryUserById(data.userId)

                if (user == null)
                    return sendError(sendPackage, mPackage.method_id, 'User doesn\'t exists', Code.Not_Found)

                sendPackage(Package.encode({
                    method_id: Methods.Query_User_Info_Response,
                    flags: 0,
                    data: LingCatProto.methods.Query_User_Info_Response.encode({
                        info: LingCatProto.classes.IUser.create({
                            username: user.username,
                            avatarFileHash: user.avatar_file_hash,
                            nickname: user.nickname,
                            description: user.description,
                            id: user.id,
                        }),
                    }).finish()
                }))
                break
            }
            case Methods.Get_User_Id_By_Username_Request: {
                const data = LingCatProto.methods.Get_User_Id_By_Username_Request.decode(mPackage.data)

                await TokenManager.verifyAccessToken(data.accessToken)

                const user = await UserDataBase.queryUserByUserName(data.username)

                if (user == null)
                    return sendError(sendPackage, mPackage.method_id, 'User doesn\'t exists', Code.Not_Found)

                sendPackage(Package.encode({
                    method_id: Methods.Get_User_Id_By_Username_Response,
                    flags: 0,
                    data: LingCatProto.methods.Get_User_Id_By_Username_Response.encode({
                        userId: user.id,
                    }).finish()
                }))
                break
            }
            case Methods.Query_My_User_Info_Request: {
                const data = LingCatProto.methods.Query_My_User_Info_Request.decode(mPackage.data)

                const user = (await UserDataBase.queryUserById((await TokenManager.verifyAccessToken(data.accessToken)).user_id))!

                sendPackage(Package.encode({
                    method_id: Methods.Query_My_User_Info_Response,
                    flags: 0,
                    data: LingCatProto.methods.Query_My_User_Info_Response.encode({
                        info: LingCatProto.classes.IUser.create({
                            username: user.username,
                            avatarFileHash: user.avatar_file_hash,
                            nickname: user.nickname,
                            description: user.description,
                            id: user.id,
                        }),
                    }).finish()
                }))
                break
            }
            /**
             * ===============================
             *            更新头像
             * ===============================
             */
            case Methods.Update_My_Profile_Request: {
                const data = LingCatProto.methods.Update_My_Profile_Request.decode(mPackage.data)

                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id

                if (data.avatarFileHash != '' && data.avatarFileHash)
                    if (await FileManager.queryFileByHash(data.avatarFileHash) == null)
                        return sendError(sendPackage, mPackage.method_id, 'File doesn\'t exists', Code.Not_Found)
                    else
                        await UserDataBase.updateAvatarFileHash(user_id, data.avatarFileHash!)

                if (data.username)
                    await UserDataBase.updateUserName(user_id, data.username)
                if (data.nickname)
                    await UserDataBase.updateNickName(user_id, data.nickname)
                if (data.description)
                    await UserDataBase.updateDescription(user_id, data.description)

                sendPackage(Package.encode({
                    method_id: Methods.Update_My_Profile_Response,
                    flags: 0,
                    data: LingCatProto.methods.Update_My_Profile_Response.encode({}).finish()
                }))
                break
            }
            case Methods.Verify_Password_Identity_Request: {
                const data = LingCatProto.methods.Verify_Password_Identity_Request.decode(mPackage.data)
                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id

                // 1. 获取用户信息
                const user = await UserDataBase.queryUserById(user_id)
                if (!user) {
                    return sendError(sendPackage, mPackage.method_id, 'User not found', Code.Not_Found)
                }

                // 2. 验证旧密码（如果你提供了 old_password 字段）
                if (data.oldPassword) {
                    const hashedInput = UserDataBase.hashifyPassword(data.oldPassword)
                    if (user.password !== hashedInput) {
                        return sendError(sendPackage, mPackage.method_id, 'Incorrect password', Code.Forbidden)
                    }
                } else {
                    // 如果未来扩展其他验证方式（如邮箱验证码），在这里添加 else if
                    return sendError(sendPackage, mPackage.method_id, 'No valid credential provided', Code.Bad_Request)
                }

                // 3. 签发一次性 change_token（有效期 5 分钟）
                const changeToken = TokenManager.signChangePasswordTokenForUser(user_id)

                // 4. 返回响应
                sendPackage(Package.encode({
                    method_id: Methods.Verify_Password_Identity_Response,
                    flags: 0,
                    data: LingCatProto.methods.Verify_Password_Identity_Response.encode({
                        changeToken,
                    }).finish()
                }))
                break
            }
            case Methods.Change_Password_Request: {
                const data = LingCatProto.methods.Change_Password_Request.decode(mPackage.data)
                const accessToken = await TokenManager.verifyAccessToken(data.accessToken)
                const user_id = accessToken.user_id

                // 1. 验证 change_token
                const tokenPayload = await TokenManager.verifyChangePasswordToken(data.changeToken, user_id)
                if (!tokenPayload) {
                    return sendError(sendPackage, mPackage.method_id, 'Invalid or expired change token', Code.Forbidden)
                }

                // 2. 更新密码
                const hashedNew = UserDataBase.hashifyPassword(data.newPassword)
                await UserDataBase.updateRawPassWord(user_id, hashedNew)

                // 3. 保留当前设备，撤销其他设备的会话和 refresh token
                const revoked = await DeviceSessionDataBase.revokeOtherSessions(user_id, accessToken.session_id)
                for (const sessionId of revoked) {
                    connections.disconnectSession(user_id, sessionId)
                }

                sendPackage(Package.encode({
                    method_id: Methods.Change_Password_Response,
                    flags: 0,
                    data: LingCatProto.methods.Change_Password_Response.encode({}).finish()
                }))
                break
            }
            /**
 * ===============================
 *        设置用户备注
 * ===============================
 */
            case Methods.Set_User_Remark_Request: {
                const data = LingCatProto.methods.Set_User_Remark_Request.decode(mPackage.data)
                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id

                if (data.targetUserId === user_id)
                    return sendError(sendPackage, mPackage.method_id, '不能给自己设置备注', Code.Bad_Request)

                if (!await UserDataBase.queryUserById(data.targetUserId))
                    return sendError(sendPackage, mPackage.method_id, '目标用户不存在', Code.Not_Found)

                await UserRemarkDataBase.set(user_id, data.targetUserId, data.remark)

                // 广播给自己的所有设备 (多设备同步)
                broadcastToUserClients(connections, user_id, (emit) => emit(Package.encode({
                    method_id: Methods.User_Remarks_Changed_Event,
                    flags: 0,
                    data: LingCatProto.methods.User_Remarks_Changed_Event.encode({}).finish(),
                })))

                sendPackage(Package.encode({
                    method_id: Methods.Set_User_Remark_Response,
                    flags: 0,
                    data: LingCatProto.methods.Set_User_Remark_Response.encode({}).finish(),
                }))
                break
            }

            /**
             * ===============================
             *        拉取我的所有备注
             * ===============================
             */
            case Methods.Get_My_User_Remarks_Request: {
                const data = LingCatProto.methods.Get_My_User_Remarks_Request.decode(mPackage.data)
                const user_id = (await TokenManager.verifyAccessToken(data.accessToken)).user_id

                const remarks = await UserRemarkDataBase.getAllByUser(user_id)

                sendPackage(Package.encode({
                    method_id: Methods.Get_My_User_Remarks_Response,
                    flags: 0,
                    data: LingCatProto.methods.Get_My_User_Remarks_Response.encode({
                        myUserId: user_id,
                        remarks: remarks.map(r => ({
                            userId: r.target_user_id,
                            remark: r.remark,
                        })),
                    }).finish(),
                }))
                break
            }
            /**
             * ===============================
             *         查询用户在线状态
             * ===============================
             */
            case Methods.Get_Online_Status_Request: {
                const data = LingCatProto.methods.Get_Online_Status_Request.decode(mPackage.data)

                // 必须已登录
                try {
                    await TokenManager.verifyAccessToken(data.accessToken)
                } catch {
                    return sendError(sendPackage, mPackage.method_id, 'Token is invalid', Code.UnAuthorized)
                }

                // 去重并限制单次查询数量
                const ids = Array.from(new Set(data.userIds ?? [])).slice(0, 500)
                const statuses = ids.map((id) => ({
                    userId: id,
                    online: connections.isOnline(id),
                }))

                sendPackage(Package.encode({
                    method_id: Methods.Get_Online_Status_Response,
                    flags: 0,
                    data: LingCatProto.methods.Get_Online_Status_Response.encode({ statuses }).finish(),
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