import { IChat, IChatAdmin, IUser, LingCatProto } from 'lingcat-protocol'
import UserChatLinker from './data/UserChatLinker.ts'
import { UserDataBase } from '../users/index.ts'

export async function IChatToProtoChat(c: IChat, user_id?: string, isMember?: boolean) {
    let a: LingCatProto.classes.IChat.$Properties = {
        id: c.id,
        title: c.title,
        chatUnique: c.chat_unique,
        type: c.type,
        avatarFileHash: c.avatar_file_hash,
        settings: c.settings,
        lastMessageId: c.last_message_id,
        lastMessageTime: c.last_message_time,
        description: c.description,
        lastMessageText: c.last_message_text,
        isMember: isMember == undefined ? c.is_member : isMember,
        favourited: c.favourited,
        unreadCount: c.unread_count,
    }
    if (c.type == 'private' && user_id) {
        const anotherUserId = await UserChatLinker.getAnotherUserInPrivateChat(c.id, user_id)
        if (anotherUserId) {
            const anotherUser = await UserDataBase.queryUserById(anotherUserId)
            if (anotherUser) {
                a.avatarFileHash = anotherUser.avatar_file_hash
                a.title = anotherUser.nickname
                a.peerUserId = anotherUserId
            }
        }
    }
    return a
}

export function IUserToProtoUser(user: IUser) {
    return {
        id: user.id,
        username: user.username,
        nickname: user.nickname,
        description: user.description,
        avatarFileHash: user.avatar_file_hash,
    } as LingCatProto.classes.IUser.$Properties
}

export function IChatAdminToProtoAdmin(user: IChatAdmin) {
    return {
        ...IUserToProtoUser(user),
        role: user.role,
        permissions: user.permissions,
        belongToChatId: user.belong_to_chat_id,
    } as LingCatProto.classes.IChatAdmin.$Properties
}
