import crypto from 'node:crypto'
import type { IJoinChatRequest } from 'lingcat-protocol'
import { db } from '../../../core/database/db.ts'

const tableName = 'ChatJoinRequests'

export default class JoinRequestDataBase {
    static async get(chat_id: string, user_id: string) {
        return await db<IJoinChatRequest>(tableName).where({ chat_id, user_id }).first()
    }

    static async getById(id: string) {
        return await db<IJoinChatRequest>(tableName).where({ id }).first()
    }

    static async listPending(chat_id: string, limit = 100) {
        return await db<IJoinChatRequest>(tableName)
            .where({ chat_id, status: 'pending' })
            .orderBy('created_at', 'asc')
            .limit(Math.max(1, Math.min(limit, 200)))
    }

    static async submit(chat_id: string, user_id: string, answer?: string | null) {
        const existing = await this.get(chat_id, user_id)
        if (existing?.status === 'pending') return existing

        const now = Date.now()
        if (existing) {
            await db(tableName).where({ chat_id, user_id }).update({
                answer: answer ?? null,
                status: 'pending',
                created_at: now,
                reviewed_at: null,
                reviewed_by: null,
            })
            return (await this.get(chat_id, user_id))!
        }

        const row: IJoinChatRequest = {
            id: crypto.randomUUID(),
            chat_id,
            user_id,
            answer: answer ?? null,
            status: 'pending',
            created_at: now,
        }
        await db(tableName).insert(row)
        return row
    }

    static async review(id: string, status: 'approved' | 'rejected', reviewed_by: string) {
        await db(tableName).where({ id, status: 'pending' }).update({
            status,
            reviewed_at: Date.now(),
            reviewed_by,
        })
    }
}
