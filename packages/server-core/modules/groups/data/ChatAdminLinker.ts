import { Code, AvailableChatAdminPermissions, type AvailableChatAdminPermission, type AdminRole, type IChatAdmin } from 'lingcat-protocol'
import { db } from "../../../core/database/db.ts"
import GroupDataBase from './GroupDataBase.ts'

interface IChatAdminLink {
    chat_id: string
    user_id: string
    role: AdminRole
    permissions: string
}

export type { IChatAdminLink }

const legacyTableName = 'ChatAdminLinker'

export default class ChatAdminLinker {
    static async isAdmin(chat_id: string, user_id: string) {
        const member = await GroupDataBase.queryMember(chat_id, user_id)
        return member?.role === 'owner' || member?.role === 'admin'
    }

    static async isOwner(chat_id: string, user_id: string) {
        const group = await GroupDataBase.queryByChatId(chat_id)
        if (group?.owner_id === user_id) return true
        const member = await GroupDataBase.queryMember(chat_id, user_id)
        return member?.role === 'owner'
    }

    static async getUserPermissions(chat_id: string, user_id: string): Promise<Record<AvailableChatAdminPermission, boolean>> {
        if (await this.isOwner(chat_id, user_id)) {
            const perm = {} as Record<AvailableChatAdminPermission, boolean>
            AvailableChatAdminPermissions.forEach((v) => perm[v] = true)
            return perm
        }

        const member = await GroupDataBase.queryMember(chat_id, user_id)
        if (!member || member.role !== 'admin') return {}
        return JSON.parse(member.permissions || '{}')
    }

    static async checkAdminPermission(chat_id: string, user_id: string, permission: string) {
        if (await this.isOwner(chat_id, user_id)) return true

        const member = await GroupDataBase.queryMember(chat_id, user_id)
        if (!member || member.role !== 'admin') return false

        const perms = JSON.parse(member.permissions || '{}')
        return perms[permission] == true
    }

    static async queryAdminsOfChat(chat_id: string) {
        const rows = await db('GroupMembers as gm')
            .join('Users as u', 'gm.user_id', 'u.id')
            .where('gm.group_id', chat_id)
            .whereIn('gm.role', ['owner', 'admin'])
            .select(
                'u.*',
                'gm.role',
                'gm.permissions',
                'gm.group_id as belong_to_chat_id'
            ) as IChatAdmin[]

        const ownerPermissions = {}
        AvailableChatAdminPermissions.forEach((v) => ownerPermissions[v] = true)
        const ownerIndex = rows.findIndex((v) => v.role == 'owner')
        ownerIndex != -1 && (rows[ownerIndex].permissions = JSON.stringify(ownerPermissions))
        return rows
    }

    static async updateAdminPermissions(chat_id: string, user_id: string, permissions: string) {
        let permsObj: Record<string, boolean>
        try {
            permsObj = JSON.parse(permissions)
        } catch (e) {
            throw {
                message: '权限数据不是有效的 JSON 格式',
                cause: e,
                code: Code.Bad_Request,
            }
        }

        // 2. 校验权限名称是否在白名单内
        const validKeys = new Set(AvailableChatAdminPermissions)
        const invalidKeys = Object.keys(permsObj).filter(key => !validKeys.has(key))
        if (invalidKeys.length > 0) {
            throw {
                message: `非法权限名称: ${invalidKeys.join(', ')}`,
                code: Code.Bad_Request,
            }
        }

        // 3. 确保权限值为布尔类型
        for (const [key, value] of Object.entries(permsObj)) {
            if (typeof value !== 'boolean') {
                throw {
                    message: `权限 "${key}" 的值必须是布尔类型`,
                    code: Code.Bad_Request,
                }
            }
        }

        await db('GroupMembers')
            .update({ permissions: JSON.stringify(permsObj) })
            .where({ group_id: chat_id, user_id })

        await db<IChatAdminLink>(legacyTableName)
            .update({ permissions: JSON.stringify(permsObj) })
            .where({ user_id, chat_id })
    }

    static async addAdmin(chat_id: string, user_id: string, role: AdminRole = 'admin') {
        await GroupDataBase.ensureForChat(chat_id)

        const existing = await GroupDataBase.queryMember(chat_id, user_id)
        if (existing) {
            await db('GroupMembers')
                .update({ role })
                .where({ group_id: chat_id, user_id })
        } else {
            await GroupDataBase.setRole(chat_id, user_id, role, '{}')
        }

        if (role === 'owner') {
            await GroupDataBase.updateOwner(chat_id, user_id)
        }

        await db<IChatAdminLink>(legacyTableName)
            .insert({ user_id, chat_id, role })
            .onConflict(['user_id', 'chat_id'])
            .merge(['role'])
    }

    static async removeAdmin(chat_id: string, user_id: string) {
        if (await this.isOwner(chat_id, user_id)) return

        await db('GroupMembers')
            .update({ role: 'member', permissions: '{}' })
            .where({ group_id: chat_id, user_id })

        await db(legacyTableName)
            .where({ user_id, chat_id })
            .del()
    }
}
