import { db } from "../../../core/database/db.ts"
import { IChat, IMessageEntity } from "lingcat-protocol"
import ChatDataBase from "./ChatDataBase.ts"
import UserDataBase from "../../users/data/UserDataBase.ts"
import ChatSummaryDataBase from "./ChatSummaryDataBase.ts"
import DirectChatDataBase from "./DirectChatDataBase.ts"
import GroupDataBase from "../../groups/data/GroupDataBase.ts"

interface IUserChatLink {
    user_id: string
    chat_id: string
    favorited_by_user: boolean
    last_read_message_id: number
    is_pinned: boolean
    is_muted: boolean
    is_archived: boolean
    joined_at: number
}

export type { IUserChatLink }

function maskSpoilerForPreview(text: string, entitiesJson: string): string {
    let entities: IMessageEntity[] = []
    try { entities = JSON.parse(entitiesJson || '[]') } catch { return text }

    // 从后往前替换，避免 offset 漂移
    const spoilers = entities
        .filter(e => e.type === 'spoiler')
        .sort((a, b) => b.offset - a.offset)

    let out = text
    for (const s of spoilers) {
        out = out.slice(0, s.offset) + '▒'.repeat(s.length) + out.slice(s.offset + s.length)
    }
    return out
}

function mapSummaryRow(row: any): IChat {
    const text = row.summary_last_message_text ?? row.last_message_text ?? ''
    const entities = row.summary_last_message_entities ?? row.last_message_entities ?? '[]'
    const lastMessageId = Number(row.summary_last_message_id ?? row.last_message_id ?? 0)
    const lastReadMessageId = Number(row.last_read_message_id ?? 0)
    return {
        ...row,
        last_message_id: lastMessageId,
        last_message_time: row.summary_last_message_time ?? row.last_message_time ?? 0,
        last_message_text: maskSpoilerForPreview(text, entities),
        favourited: !!row.favourited,
        unread_count: Math.max(0, lastMessageId - lastReadMessageId),
    } as IChat
}

const summarySelect = [
    'c.*',
    's.last_message_id as summary_last_message_id',
    's.last_message_time as summary_last_message_time',
    's.last_message_text as summary_last_message_text',
    's.last_message_entities as summary_last_message_entities',
]

const tableName = 'ChatMembers'
export default class UserChatLinker {
    static async queryChatsOfUser(user_id: string, options: {
        limit?: number
        offset?: number
    }) {
        const { limit = 20, offset = 0 } = options
        const chats = await db(tableName + ' as ucl')
            .join('Chats as c', 'ucl.chat_id', 'c.id')
            .leftJoin('ChatSummaries as s', 's.chat_id', 'c.id')
            .where('ucl.user_id', user_id)
            .orderByRaw('COALESCE(s.last_message_time, c.last_message_time) DESC')
            .orderBy('c.id', 'asc')
            .limit(limit)
            .offset(offset)
            .select(...summarySelect, 'ucl.favorited_by_user as favourited', 'ucl.last_read_message_id as last_read_message_id')
        return chats.map(mapSummaryRow)
    }
    static async queryFavouriteChatsOfUser(user_id: string, options: {
        limit?: number
        offset?: number
    }) {
        const { limit = 20, offset = 0 } = options
        const chats = await db(tableName + ' as ucl')
            .join('Chats as c', 'ucl.chat_id', 'c.id')
            .leftJoin('ChatSummaries as s', 's.chat_id', 'c.id')
            .where('ucl.user_id', user_id)
            .andWhere('ucl.favorited_by_user', true)
            .orderByRaw('COALESCE(s.last_message_time, c.last_message_time) DESC')
            .orderBy('c.id', 'asc')
            .limit(limit)
            .offset(offset)
            .select(...summarySelect, 'ucl.favorited_by_user as favourited', 'ucl.last_read_message_id as last_read_message_id')
        return chats.map((row) => ({ ...mapSummaryRow(row), favourited: true }))
    }
    // DeepSeek
    static async searchChatsOfUser(user_id: string, keyword: string) {
        const kw = `%${keyword.trim().toLowerCase()}%`
        if (keyword.trim() == '') return []

        // 1. 搜索群聊（匹配 title 或 chat_unique）
        const groupChats = await db('Chats as c')
            .join('ChatMembers as ucl', 'c.id', 'ucl.chat_id')
            .leftJoin('ChatSummaries as s', 's.chat_id', 'c.id')
            .where('ucl.user_id', user_id)
            .andWhere('c.type', 'group')
            .andWhere(function () {
                this.where('c.title', 'like', kw)
                    .orWhere('c.chat_unique', 'like', kw)
                    .orWhere('c.id', 'like', kw)
            })
            .select(...summarySelect, 'ucl.favorited_by_user as favourited', 'ucl.last_read_message_id as last_read_message_id')

        // 2. 搜索私聊（通过 UserChatLinker 找到对方，再匹配对方昵称/用户名）
        const privateChats = await db('Chats as c')
            // 我
            .join('ChatMembers as ucl1', 'c.id', 'ucl1.chat_id')
            // 对方
            .join('ChatMembers as ucl2', 'c.id', 'ucl2.chat_id')
            // 对方用户信息
            .join('Users as u', 'u.id', 'ucl2.user_id')
            .leftJoin('ChatSummaries as s', 's.chat_id', 'c.id')
            .where('ucl1.user_id', user_id)
            // 排除自己
            .andWhere('ucl2.user_id', '!=', user_id)
            .andWhere('c.type', 'private')
            .andWhere(function () {
                this.where('u.nickname', 'like', kw)
                    .orWhere('u.username', 'like', kw)
                    .orWhere('u.id', 'like', kw)
            })
            .select(...summarySelect, 'ucl1.favorited_by_user as favourited', 'ucl1.last_read_message_id as last_read_message_id')

        const currentUser = await UserDataBase.queryUserById(user_id)!
        let selfChat: IChat | undefined
        if (currentUser) {
            const lowerKeyword = keyword.toLowerCase()
            const matchSelf = (currentUser.nickname?.toLowerCase().includes(lowerKeyword) || false) ||
                (currentUser.username?.toLowerCase().includes(lowerKeyword) || false)

            if (matchSelf) {
                // 1. 确保 "自己的私聊" 在 Chats 表中存在（ID 为 user_id_user_id）
                const selfChatId = await ChatDataBase.createOrGetPrivate({ a: user_id, b: user_id })
                // 2. 确保 UserChatLinker 中有自己的关联（防止未关联）
                await UserChatLinker.linkUserAndChat(user_id, selfChatId)
                // 3. 获取完整的聊天对象
                selfChat = (await ChatDataBase.queryChatById(selfChatId))
                selfChat!.avatar_file_hash = currentUser?.avatar_file_hash
                selfChat!.title = currentUser?.nickname
                selfChat!.favourited = await this.isUserChatFavourited(user_id, selfChatId)
                const [summary] = await ChatSummaryDataBase.get([selfChatId])
                if (summary) selfChat = mapSummaryRow({ ...selfChat, summary_last_message_id: summary.last_message_id,
                    summary_last_message_time: summary.last_message_time, summary_last_message_text: summary.last_message_text,
                    summary_last_message_entities: summary.last_message_entities,
                    last_read_message_id: summary.last_message_id, favourited: selfChat!.favourited })
            }
        }

        // 3. 合并结果，按最新消息时间降序
        const all = [...groupChats, ...privateChats].map(mapSummaryRow)
        selfChat && all.push(selfChat)
        all.sort((a, b) => (b.last_message_time || 0) - (a.last_message_time || 0) || a.id.localeCompare(b.id))
        return all
    }

    static async queryUsersOfChat(chat_id: string) {
        return (await db<IUserChatLink>(tableName).where('chat_id', chat_id)).map((v) => v.user_id)
    }

    static async queryUserChatLink(user_id: string, chat_id: string) {
        return await db<IUserChatLink>(tableName).where({ chat_id, user_id }).first()
    }

    static async isUserChatLinked(user_id: string, chat_id: string) {
        return !!await this.queryUserChatLink(user_id, chat_id)
    }

    static async isUserChatFavourited(user_id: string, chat_id: string) {
        return !!(await this.queryUserChatLink(user_id, chat_id))?.favorited_by_user
    }

    static async getAnotherUserInPrivateChat(chat_id: string, my_user_id: string) {
        const direct = await DirectChatDataBase.queryByChatId(chat_id)
        if (direct) {
            return direct.user_a_id === my_user_id ? direct.user_b_id : direct.user_a_id
        }

        // 自己的私聊没有 DirectChats 行，退回成员表判断
        const users = await this.queryUsersOfChat(chat_id)
        if (users.length == 1)
            return my_user_id
        return users.find((id) => id != my_user_id)
    }

    static async linkUserAndChat(user_id: string, chat_id: string) {
        const chat = await ChatDataBase.queryChatById(chat_id)
        const now = Date.now()

        await db<IUserChatLink>(tableName)
            .insert({
                user_id,
                chat_id,
                joined_at: now,
            })
            .onConflict(['user_id', 'chat_id'])
            .ignore()

        if (chat?.type === 'group') {
            await GroupDataBase.addMember(chat_id, user_id, 'member', '{}', now)
        }
    }

    static async setLastRead(user_id: string, chat_id: string, message_id: number) {
        await db(tableName)
            .where({ user_id, chat_id })
            .andWhere('last_read_message_id', '<', message_id)
            .update({ last_read_message_id: message_id })
    }

    static async setUserChatFavourited(user_id: string, chat_id: string, favorite: boolean) {
        await db(tableName)
            .update({ favorited_by_user: favorite })
            .where({ user_id, chat_id })    }

    static async unlinkUserAndChat(user_id: string, chat_id: string) {
        const chat = await ChatDataBase.queryChatById(chat_id)

        await db(tableName)
            .where({ user_id, chat_id })
            .del()

        if (chat?.type === 'group') {
            await GroupDataBase.removeMember(chat_id, user_id)
        }
    }
}
