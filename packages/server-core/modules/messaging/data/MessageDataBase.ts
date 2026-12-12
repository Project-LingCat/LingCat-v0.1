import { Code, type IMessageEntity } from 'lingcat-protocol'
import { db } from "../../../core/database/db.ts"
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { base_data_path, config } from '../../../config.ts'
import { JournalMessageStore } from 'lingcat-storage-engine'
import { HttpMessageStore, type AppendResult, type MessageStore, type MessageSummary, type NewMessage } from 'lingcat-server-storage-api'
import SqliteMessageStore from './SqliteMessageStore.ts'
import ChatSummaryDataBase from '../../chat/data/ChatSummaryDataBase.ts'
import OutboxDataBase from '../../../core/events/OutboxDataBase.ts'

const tableName = 'Messages'

async function openStore(): Promise<MessageStore> {
    const settings = config.message_storage
    if (settings === undefined) return new SqliteMessageStore()
    if (settings?.mode !== 'embedded' && settings?.mode !== 'remote') throw new Error('Invalid message_storage mode')
    if (await db(tableName).select('id').first()) {
        throw new Error('Existing SQLite message history cannot be switched to the experimental message store')
    }
    if (settings.mode === 'embedded') return JournalMessageStore.open(join(base_data_path, 'message_storage'))
    const remote = new HttpMessageStore(settings.url, process.env.LINGCAT_STORAGE_TOKEN ?? '')
    await remote.latest([])
    return remote
}

const store = await openStore()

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

    static async editText(chat_id: string, id: number, text: string, entities?: IMessageEntity[]) {
        await store.edit(chat_id, id, text, entities)
    }
}
