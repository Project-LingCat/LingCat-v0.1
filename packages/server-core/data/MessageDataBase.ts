import { Code, type IMessageEntity } from 'lingcat-protocol'
import { db } from "./db.ts"
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { base_data_path, config } from '../config.ts'
import { JournalMessageStore } from 'lingcat-storage-engine'
import { HttpMessageStore, type AppendResult, type MessageStore, type MessageSummary, type NewMessage } from 'lingcat-server-storage-api'
import SqliteMessageStore from './SqliteMessageStore.ts'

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

    static async addMessage(msg: NewMessage, requestKey?: string) {
        return (await this.addMessageResult(msg, requestKey)).id
    }

    static async addMessageResult(msg: NewMessage, requestKey?: string): Promise<AppendResult> {
        if (!msg.chat_id) throw { message: "chat_id must be provided", code: Code.Bad_Request }
        return await store.appendResult(requestKey ?? `system:${randomUUID()}`, msg)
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
