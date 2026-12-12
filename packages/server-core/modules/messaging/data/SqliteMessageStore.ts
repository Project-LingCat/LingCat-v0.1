import { Code, type IMessage, type IMessageEntity } from 'lingcat-protocol'
import type { AppendResult, MessagePage, MessageStore, MessageSummary, NewMessage } from './MessageStore.ts'
import { db } from '../../../core/database/db.ts'
import ChatDataBase from '../../chat/data/ChatDataBase.ts'

const tableName = 'Messages'

function parseEntities(value: unknown): IMessageEntity[] {
    try {
        return JSON.parse(String(value ?? '[]')) as IMessageEntity[]
    } catch {
        return []
    }
}

function isUniqueViolation(error: any) {
    const text = String(error?.message ?? error)
    return error?.code === 'SQLITE_CONSTRAINT' || text.includes('UNIQUE constraint failed') || text.includes('duplicate key')
}

export default class SqliteMessageStore implements MessageStore {
    append(requestId: string, message: NewMessage) {
        return this.appendResult(requestId, message).then((result) => result.id)
    }

    async appendResult(requestId: string, message: NewMessage): Promise<AppendResult> {
        const expectedEntities = JSON.stringify(message.entities ?? [])
        const sameMessage = (row: any) =>
            row.sender_user_id === (message.sender_user_id ?? null) &&
            !!row.system === !!message.system &&
            row.text === message.text &&
            row.entities === expectedEntities &&
            (row.client_message_id ?? null) === (message.client_message_id ?? null)

        try {
            return await db.transaction(async (trx) => {
                const existing = await trx(tableName).where({ chat_id: message.chat_id, request_key: requestId }).first()
                if (existing) {
                    if (!sameMessage(existing)) throw { message: 'Request key already used with a different message', code: Code.Bad_Request }
                    return { id: Number(existing.id), created: false }
                }

                const rows: any = await trx.raw(
                    `INSERT INTO ${tableName} (chat_id, id, request_key, client_message_id, sender_user_id, system, text, entities, time)
                     SELECT ?, COALESCE(MAX(id), 0) + 1, ?, ?, ?, ?, ?, ?, ?
                     FROM ${tableName} WHERE chat_id = ?
                     RETURNING id`,
                    [
                        message.chat_id,
                        requestId,
                        message.client_message_id ?? null,
                        message.sender_user_id ?? null,
                        message.system ? 1 : 0,
                        message.text,
                        expectedEntities,
                        message.time,
                        message.chat_id,
                    ]
                )

                const rawId = Array.isArray(rows) ? rows[0]?.id : rows?.id
                const id = typeof rawId === 'string' ? Number(rawId) : (rawId as number)

                await ChatDataBase.updateLastMessage(message.chat_id, id, message.time, trx)
                return { id, created: true }
            })
        } catch (error) {
            if (isUniqueViolation(error)) {
                const existing = await db(tableName).where({ chat_id: message.chat_id, request_key: requestId }).first()
                if (existing) {
                    if (!sameMessage(existing)) throw { message: 'Request key already used with a different message', code: Code.Bad_Request }
                    return { id: Number(existing.id), created: false }
                }
            }
            throw error
        }
    }

    async list(chatId: string, options: MessagePage) {
        const query = db<IMessage>(tableName)
            .select('*')
            .where('chat_id', chatId)

        let rows: any[]
        if (options.before != null)
            rows = (await query
                .andWhere('id', '<', options.before)
                .orderBy('id', 'desc')
                .limit(options.limit || 20)).reverse()
        else if (options.after != null)
            rows = await query
                .andWhere('id', '>', options.after)
                .orderBy('id', 'asc')
                .limit(options.limit || 20)
        else
            rows = (await query.orderBy('id', 'desc').limit(options.limit || 20)).reverse()

        return rows.map((row) => ({
            ...row,
            id: Number(row.id),
            entities: parseEntities(row.entities),
        })) as IMessage[]
    }

    async latest(chatIds: string[]): Promise<MessageSummary[]> {
        const rows = await Promise.all(chatIds.map((chatId) =>
            db<IMessage>(tableName).where('chat_id', chatId).orderBy('id', 'desc').first()
        ))

        return rows.flatMap((row) => row ? [{
            id: Number(row.id),
            chat_id: row.chat_id,
            time: row.time,
            text: row.text,
            entities: parseEntities((row as any).entities),
        }] : [])
    }

    async edit(chatId: string, id: number, text: string, entities?: IMessageEntity[]) {
        const updates: Record<string, any> = { text, edited_at: Date.now() }
        if (entities !== undefined) updates.entities = JSON.stringify(entities)
        await db(tableName).update(updates).where({ chat_id: chatId, id })
    }

    async recall(chatId: string, id: number, at: number) {
        await db(tableName).where({ chat_id: chatId, id }).update({ recalled_at: at })
    }

    async close() { }
}
