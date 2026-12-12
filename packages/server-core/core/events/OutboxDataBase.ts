import { db } from '../database/db.ts'

export interface IOutboxEvent {
    id: number
    event_key: string
    type: string
    payload: string
    created_at: number
    processed_at?: number | null
    attempts: number
    last_error?: string | null
}

export default class OutboxDataBase {
    static async enqueue(type: string, event_key: string, payload: object) {
        await db<IOutboxEvent>('OutboxEvents')
            .insert({
                event_key,
                type,
                payload: JSON.stringify(payload),
                created_at: Date.now(),
            })
            .onConflict('event_key')
            .ignore()
    }

    static async pending(limit = 100) {
        return await db<IOutboxEvent>('OutboxEvents')
            .whereNull('processed_at')
            .orderBy('id', 'asc')
            .limit(limit)
    }

    static async markProcessed(id: number, at = Date.now()) {
        await db<IOutboxEvent>('OutboxEvents').where({ id }).update({ processed_at: at, last_error: null })
    }

    static async markFailed(id: number, error: unknown) {
        const row = await db<IOutboxEvent>('OutboxEvents').where({ id }).first()
        if (!row) return
        await db<IOutboxEvent>('OutboxEvents').where({ id }).update({
            attempts: row.attempts + 1,
            last_error: String(error).slice(0, 2000),
        })
    }
}
