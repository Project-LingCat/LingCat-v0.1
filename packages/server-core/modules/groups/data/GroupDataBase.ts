import { db } from '../../../core/database/db.ts'

export interface IGroup {
    id: string
    chat_id: string
    name: string
    owner_id?: string | null
    created_at: number
}

export interface IGroupMember {
    group_id: string
    user_id: string
    role: string
    permissions: string
    joined_at: number
}

export default class GroupDataBase {
    static async create(group: { id: string, chat_id: string, name: string, owner_id?: string | null, created_at?: number }) {
        await db<IGroup>('Groups')
            .insert({
                id: group.id,
                chat_id: group.chat_id,
                name: group.name,
                owner_id: group.owner_id ?? null,
                created_at: group.created_at ?? Date.now(),
            })
            .onConflict('id')
            .ignore()
    }

    /** 兼容旧数据: 群会话已存在但 Groups 行缺失时补建 */
    static async ensureForChat(chat_id: string) {
        const existing = await this.queryByChatId(chat_id)
        if (existing) return existing

        const chat = await db('Chats').where('id', chat_id).first()
        if (!chat || chat.type !== 'group') return undefined

        await this.create({
            id: chat_id,
            chat_id,
            name: chat.title ?? '',
            created_at: chat.created_at,
        })
        return await this.queryByChatId(chat_id)
    }

    static async queryByChatId(chat_id: string) {
        return await db<IGroup>('Groups').where('chat_id', chat_id).first()
    }

    static async updateName(chat_id: string, name: string) {
        await db<IGroup>('Groups').where('chat_id', chat_id).update({ name })
    }

    static async updateOwner(chat_id: string, user_id: string) {
        await this.ensureForChat(chat_id)
        await db<IGroup>('Groups').where('chat_id', chat_id).update({ owner_id: user_id })
    }

    static async addMember(chat_id: string, user_id: string, role = 'member', permissions = '{}', joined_at = Date.now()) {
        await this.ensureForChat(chat_id)
        await db<IGroupMember>('GroupMembers')
            .insert({
                group_id: chat_id,
                user_id,
                role,
                permissions,
                joined_at,
            })
            .onConflict(['group_id', 'user_id'])
            .ignore()
    }

    static async removeMember(chat_id: string, user_id: string) {
        await db<IGroupMember>('GroupMembers')
            .where({ group_id: chat_id, user_id })
            .del()
    }

    static async queryMember(chat_id: string, user_id: string) {
        return await db<IGroupMember>('GroupMembers')
            .where({ group_id: chat_id, user_id })
            .first()
    }

    static async isMember(chat_id: string, user_id: string) {
        return !!await this.queryMember(chat_id, user_id)
    }

    static async setRole(chat_id: string, user_id: string, role: string, permissions = '{}') {
        await this.ensureForChat(chat_id)
        await db<IGroupMember>('GroupMembers')
            .insert({
                group_id: chat_id,
                user_id,
                role,
                permissions,
                joined_at: Date.now(),
            })
            .onConflict(['group_id', 'user_id'])
            .merge(['role', 'permissions'])
    }

    static async queryMembers(chat_id: string) {
        return await db<IGroupMember>('GroupMembers').where('group_id', chat_id)
    }
}
