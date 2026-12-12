import type { IMessage } from 'lingcat-protocol'
import type { AppendResult, NewMessage } from './MessageStore.ts'
import SqliteMessageStore from './SqliteMessageStore.ts'
import { db } from '../../../core/database/db.ts'
import ChatDataBase from '../../chat/data/ChatDataBase.ts'

const tableName = 'Messages'

function isUniqueViolation(error: any) {
    return error?.code === '23505' || String(error?.message ?? error).includes('duplicate key')
}

export default class PostgresMessageStore extends SqliteMessageStore {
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
                    if (!sameMessage(existing)) throw new Error('Request key already used with a different message')
                    return { id: Number(existing.id), created: false }
                }

                // PostgreSQL: 锁定会话行，串行分配群内消息序号
                await trx('Chats').where({ id: message.chat_id }).forUpdate().first()
                const maxRow = await trx(tableName).where({ chat_id: message.chat_id }).max('id as max').first()
                const id = Number((maxRow as any)?.max ?? 0) + 1

                await trx(tableName).insert({
                    chat_id: message.chat_id,
                    id,
                    request_key: requestId,
                    client_message_id: message.client_message_id ?? null,
                    sender_user_id: message.sender_user_id ?? null,
                    system: message.system ?? false,
                    text: message.text,
                    entities: expectedEntities,
                    time: message.time,
                })

                await ChatDataBase.updateLastMessage(message.chat_id, id, message.time, trx)
                return { id, created: true }
            })
        } catch (error) {
            if (isUniqueViolation(error)) {
                const existing = await db(tableName).where({ chat_id: message.chat_id, request_key: requestId }).first()
                if (existing) {
                    if (!sameMessage(existing)) throw new Error('Request key already used with a different message')
                    return { id: Number(existing.id), created: false }
                }
            }
            throw error
        }
    }

    async list(chatId: string, options: Parameters<SqliteMessageStore['list']>[1]) {
        const rows = await super.list(chatId, options) as any[]
        return rows.map((row) => ({
            ...row,
            id: Number(row.id),
            time: Number(row.time),
            edited_at: row.edited_at == null ? row.edited_at : Number(row.edited_at),
        })) as IMessage[]
    }

    async latest(chatIds: string[]) {
        const rows = await super.latest(chatIds)
        return rows.map((row) => ({ ...row, id: Number(row.id), time: Number(row.time) }))
    }

    async edit(chatId: string, id: number, text: string, entities?: Parameters<SqliteMessageStore['edit']>[3]) {
        await super.edit(chatId, id, text, entities)
    }
}
