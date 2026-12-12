import type { IMessage, IMessageEntity } from 'lingcat-protocol'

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
    recall(chatId: string, id: number, at: number): Promise<void>
    close(): Promise<void>
}
