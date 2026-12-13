import { Code, type IMessage, type IMessageEntity } from 'lingcat-protocol'
import { db } from "../../../core/database/db.ts"
import { randomUUID } from 'node:crypto'
import { type AppendResult, type MessageSummary, type NewMessage } from './MessageStore.ts'
import SqliteMessageStore from './SqliteMessageStore.ts'
import PostgresMessageStore from './PostgresMessageStore.ts'
import { databaseClient } from '../../../core/database/db.ts'
import ChatSummaryDataBase from '../../chat/data/ChatSummaryDataBase.ts'
import OutboxDataBase from '../../../core/events/OutboxDataBase.ts'

const store = databaseClient === 'postgres' ? new PostgresMessageStore() : new SqliteMessageStore()

export default class MessageDataBase {
    static async latest(chatIds: string[]): Promise<Map<string, MessageSummary>> {
        const result = new Map<string, MessageSummary>()
        for (let start = 0; start < chatIds.length; start += 100) {
            for (const message of await store.latest(chatIds.slice(start, start + 100))) {
                result.set(message.chat_id, message)
            }
        }
        return result
    }

    static async close() { await store.close() }

    /** 补齐缺失的会话摘要（迁移后或日志存储首次启动时） */
    static async rebuildChatSummaries() {
        const missing = await db('Chats')
            .whereNotExists(function () {
                this.select('*').from('ChatSummaries').whereRaw('ChatSummaries.chat_id = Chats.id')
            })
            .pluck('id')
        for (let start = 0; start < missing.length; start += 100) {
            const latest = await this.latest(missing.slice(start, start + 100))
            for (const message of latest.values()) {
                await ChatSummaryDataBase.apply({
                    chat_id: message.chat_id,
                    id: message.id,
                    time: message.time,
                    text: message.text,
                    entities: message.entities,
                })
            }
        }
    }

    static async addMessage(msg: NewMessage, requestKey?: string) {
        return (await this.addMessageResult(msg, requestKey)).id
    }

    static async addMessageResult(msg: NewMessage, requestKey?: string): Promise<AppendResult> {
        if (!msg.chat_id) throw { message: "chat_id must be provided", code: Code.Bad_Request }
        const result = await store.appendResult(requestKey ?? `system:${randomUUID()}`, msg)

        if (result.created) {
            const summary = {
                chat_id: msg.chat_id,
                id: result.id,
                time: msg.time,
                text: msg.text,
                entities: msg.entities,
                sender_user_id: msg.sender_user_id,
                client_message_id: msg.client_message_id,
            }
            try {
                await OutboxDataBase.enqueue('chat.message_appended', `message:${msg.chat_id}:${result.id}`, summary)
            } catch (error) {
                console.error('[Outbox] failed to enqueue message event', error)
            }
            await ChatSummaryDataBase.apply(summary)
        }

        return result
    }

    static async getMessages(
        chat_id: string,
        options: {
            before?: number,
            after?: number,
            limit?: number
        }
    ) {
        return await store.list(chat_id, {
            before: options.before ?? undefined,
            after: options.after ?? undefined,
            limit: options.limit || 20,
        })
    }

    static async search(user_id: string, query: string, options: { chat_id?: string, limit?: number, offset?: number }) {
        const limit = Math.max(1, Math.min(options.limit ?? 30, 100))
        const offset = Math.max(0, Math.min(options.offset ?? 0, 10000))
        const useFts = databaseClient === 'sqlite' && query.length >= 3

        const statement = db('Messages as m')
            .join('ChatMembers as cm', 'm.chat_id', 'cm.chat_id')
            .where('cm.user_id', user_id)
            .whereNull('m.recalled_at')
            .orderBy([{ column: 'm.time', order: 'desc' }, { column: 'm.id', order: 'desc' }])
            .offset(offset)
            .limit(limit + 1)
            .select('m.*')

        if (useFts) {
            statement.joinRaw('JOIN MessageSearch ON MessageSearch.rowid = m.key_id')
            statement.whereRaw('MessageSearch MATCH ?', [`"${query.replace(/"/g, '""')}"`])
        } else {
            const escaped = query.toLowerCase().replace(/[\\%_]/g, ch => '\\' + ch)
            statement.whereRaw("lower(m.text) LIKE ? ESCAPE '\\'", [`%${escaped}%`])
        }
        if (options.chat_id) statement.where('m.chat_id', options.chat_id)

        const rows = await statement as any[]
        const hasMore = rows.length > limit
        const page = rows.slice(0, limit).map((row) => ({
            ...row,
            id: Number(row.id),
            time: Number(row.time),
            entities: (() => {
                try { return JSON.parse(String(row.entities ?? '[]')) as IMessageEntity[] } catch { return [] }
            })(),
        })) as IMessage[]
        return { messages: page, hasMore }
    }

    static async editText(chat_id: string, id: number, text: string, entities?: IMessageEntity[]) {
        await store.edit(chat_id, id, text, entities)
    }

    static async recall(chat_id: string, id: number, at: number) {
        await store.recall(chat_id, id, at)
    }
}
