export interface IMessageEntity {
    type: 'bold' | 'italic' | 'strikethrough' | 'code' | 'spoiler' | 'attachment' | 'link' | 'chat_mention' | 'user_mention' | 'reply' | 'e2e'
    offset: number
    length: number
    data?: string
}

export interface IMessage {
    id: number
    chat_id: string
    sender_user_id?: string | null
    system?: boolean | null
    text: string
    time: number
    entities?: IMessageEntity[]
    edited_at?: number
    client_message_id?: string | null
}

export type NewMessage = Omit<IMessage, 'id' | 'edited_at'>
export type MessagePage = { before?: number; after?: number; limit?: number }
export type MessageSummary = Pick<IMessage, 'id' | 'chat_id' | 'time' | 'text' | 'entities'>
export type AppendResult = { id: number; created: boolean }

export interface MessageStore {
    append(requestId: string, message: NewMessage): Promise<number>
    appendResult(requestId: string, message: NewMessage): Promise<AppendResult>
    list(chatId: string, page: MessagePage): Promise<IMessage[]>
    latest(chatIds: string[]): Promise<MessageSummary[]>
    edit(chatId: string, id: number, text: string, entities?: IMessageEntity[]): Promise<void>
    close(): Promise<void>
}

export class StorageInputError extends Error {}

export function check(condition: unknown, message: string): asserts condition {
    if (!condition) throw new StorageInputError(message)
}

export function checkKey(key: unknown): asserts key is string {
    check(typeof key === 'string' && key.length > 0 && key.length <= 256, 'Invalid storage key')
}

export function checkEntities(entities: unknown): asserts entities is IMessageEntity[] | undefined {
    check(entities === undefined || (Array.isArray(entities) && entities.every(e =>
        e && typeof e.type === 'string' && Number.isSafeInteger(e.offset) && e.offset >= 0 &&
        Number.isSafeInteger(e.length) && e.length >= 0 && (e.data === undefined || typeof e.data === 'string')
    )), 'Invalid message entities')
}
