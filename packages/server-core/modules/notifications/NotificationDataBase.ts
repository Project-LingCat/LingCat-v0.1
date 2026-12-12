import crypto from 'node:crypto'
import { db } from '../../core/database/db.ts'
import type { INotification } from 'lingcat-protocol'

const tableName = 'Notifications'

export interface CreateNotificationInput {
    user_id: string
    type: string
    title?: string | null
    body?: string | null
    chat_id?: string | null
    message_id?: number | null
}

export default class NotificationDataBase {
    static async create(input: CreateNotificationInput) {
        await db(tableName)
            .insert({
                id: crypto.randomUUID(),
                user_id: input.user_id,
                type: input.type,
                title: input.title ?? null,
                body: input.body ?? null,
                chat_id: input.chat_id ?? null,
                message_id: input.message_id ?? null,
                created_at: Date.now(),
            })
            .onConflict(['user_id', 'type', 'chat_id', 'message_id'])
            .ignore()
    }

    static async list(user_id: string, limit = 100): Promise<INotification[]> {
        return await db(tableName)
            .where({ user_id })
            .orderBy('created_at', 'desc')
            .limit(Math.max(1, Math.min(limit, 200)))
    }

    static async unreadCount(user_id: string) {
        const row = await db(tableName)
            .where({ user_id })
            .whereNull('read_at')
            .count<{ count: number }[]>('* as count')
        return Number(row[0]?.count ?? 0)
    }

    static async markRead(user_id: string, ids: string[], all = false) {
        const now = Date.now()
        const query = db(tableName).where({ user_id }).whereNull('read_at')
        if (!all) {
            if (ids.length === 0) return 0
            query.whereIn('id', ids)
        }
        await query.update({ read_at: now })
        return await this.unreadCount(user_id)
    }
}
