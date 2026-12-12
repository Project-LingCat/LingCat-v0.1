import type { IMessageEntity } from 'lingcat-protocol'
import { db } from '../../../core/database/db.ts'

export interface IChatSummary {
    chat_id: string
    last_message_id: number
    last_message_time: number
    last_message_text: string
    last_message_entities: string
    last_message_sender_user_id?: string | null
    last_message_client_message_id?: string | null
    updated_at: number
}

export interface IChatSummaryInput {
    chat_id: string
    id: number
    time: number
    text: string
    entities?: IMessageEntity[]
    sender_user_id?: string | null
    client_message_id?: string | null
}

export default class ChatSummaryDataBase {
    static async apply(message: IChatSummaryInput) {
        await db.transaction(async (trx) => {
            const existing = await trx<IChatSummary>('ChatSummaries').where({ chat_id: message.chat_id }).first()
            if (existing && existing.last_message_id > message.id) return

            const row: IChatSummary = {
                chat_id: message.chat_id,
                last_message_id: message.id,
                last_message_time: message.time,
                last_message_text: message.text,
                last_message_entities: JSON.stringify(message.entities ?? []),
                last_message_sender_user_id: message.sender_user_id ?? null,
                last_message_client_message_id: message.client_message_id ?? null,
                updated_at: Date.now(),
            }
            await trx<IChatSummary>('ChatSummaries')
                .insert(row)
                .onConflict('chat_id')
                .merge([
                    'last_message_id',
                    'last_message_time',
                    'last_message_text',
                    'last_message_entities',
                    'last_message_sender_user_id',
                    'last_message_client_message_id',
                    'updated_at',
                ])
        })
    }

    static async markRecalled(chat_id: string, message_id: number) {
        const existing = await db<IChatSummary>('ChatSummaries').where({ chat_id }).first()
        if (!existing || existing.last_message_id !== message_id) return
        await db<IChatSummary>('ChatSummaries').where({ chat_id }).update({
            last_message_text: '消息已撤回',
            last_message_entities: '[]',
            updated_at: Date.now(),
        })
    }

    static async get(chatIds: string[]) {
        if (chatIds.length === 0) return []
        return await db<IChatSummary>('ChatSummaries').whereIn('chat_id', chatIds)
    }
}
