import { check, StorageInputError, type AppendResult, type IMessage, type IMessageEntity, type MessagePage,
    type MessageStore, type MessageSummary, type NewMessage } from './MessageStore.ts'

export const MESSAGE_RPC_PREFIX = '/internal/storage/v1/messages'

export class HttpMessageStore implements MessageStore {
    private url: URL

    constructor(url: string, private token: string, private timeoutMs = 5000) {
        this.url = new URL(url)
        check(['http:', 'https:'].includes(this.url.protocol) && !this.url.username && !this.url.password &&
            !this.url.search && !this.url.hash && this.url.pathname === '/', 'Storage RPC URL must be an HTTP(S) origin')
        check(token.length >= 32, 'Storage RPC token must be at least 32 characters')
    }

    private async call<T>(operation: string, payload: object, attempts = 1): Promise<T> {
        const body = JSON.stringify(payload)
        for (let attempt = 1; ; attempt++) {
            try {
                const response = await fetch(new URL(`${MESSAGE_RPC_PREFIX}/${operation}`, this.url), {
                    method: 'POST', headers: { authorization: `Bearer ${this.token}`, 'content-type': 'application/json' },
                    body, signal: AbortSignal.timeout(this.timeoutMs), redirect: 'error',
                })
                if (!response.ok) {
                    await response.body?.cancel()
                    if (response.status < 500) throw new StorageInputError(`Storage RPC rejected request (HTTP ${response.status})`)
                    throw new Error(`Storage RPC unavailable (HTTP ${response.status})`)
                }
                const reply = await response.json() as { result: T }
                if (!reply || !Object.hasOwn(reply, 'result')) throw new Error('Invalid storage RPC response')
                return reply.result
            } catch (error) {
                if (attempt === attempts || error instanceof StorageInputError) throw error
            }
        }
    }

    append(requestId: string, message: NewMessage) { return this.call<number>('append', { requestId, message }, 2) }
    appendResult(requestId: string, message: NewMessage) { return this.call<AppendResult>('append-result', { requestId, message }, 2) }
    list(chatId: string, page: MessagePage) { return this.call<IMessage[]>('list', { chatId, page }) }
    latest(chatIds: string[]) { return this.call<MessageSummary[]>('latest', { chatIds }) }
    async edit(chatId: string, id: number, text: string, entities?: IMessageEntity[]) {
        await this.call('edit', { chatId, id, text, entities })
    }
    async close() {}
}
