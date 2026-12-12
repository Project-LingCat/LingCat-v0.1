import { mkdir, open, unlink, type FileHandle } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { check, checkEntities, checkKey, type IMessage, type IMessageEntity, type MessagePage,
    type MessageStore, type NewMessage } from 'lingcat-server-storage-api'

type RecordV1 = { op: 'append'; requestId: string; message: IMessage } |
    { op: 'edit'; chatId: string; id: number; text: string; entities?: IMessageEntity[]; at: number }

const fingerprint = (message: NewMessage) => createHash('sha256').update(JSON.stringify({
    chat_id: message.chat_id,
    sender_user_id: message.sender_user_id ?? null,
    system: message.system ?? false,
    text: message.text,
    entities: message.entities ?? [],
    client_message_id: message.client_message_id ?? null,
})).digest('hex')

export class JournalMessageStore implements MessageStore {
    private chats = new Map<string, IMessage[]>()
    private requests = new Map<string, Map<string, { id: number; payload: string }>>()
    private writes = Promise.resolve()
    private failed = false
    private closing?: Promise<void>

    private constructor(private file: FileHandle, private lockPath: string) {}

    static async open(directory: string) {
        await mkdir(directory, { recursive: true })
        const lockPath = join(directory, 'messages-v1.lock')
        const lock = await open(lockPath, 'wx')
        let file: FileHandle | undefined
        try {
            await lock.writeFile(`${process.pid}\n`)
            file = await open(join(directory, 'messages-v1.log'), 'a+')
            const store = new JournalMessageStore(file, lockPath)
            const journal = await file.readFile()
            const complete = journal.lastIndexOf(10) + 1
            if (complete) {
                for (const line of journal.subarray(0, complete - 1).toString('utf8').split('\n')) {
                    store.apply(JSON.parse(line))
                }
            }
            // An interrupted append may leave a partial record at EOF.
            if (complete !== journal.length) await file.truncate(complete)
            // Persist the journal directory entry as well as file contents.
            const dir = await open(directory, 'r')
            try { await file.sync(); await dir.sync() } finally { await dir.close() }
            return store
        } catch (error) {
            try { await file?.close() } finally { await unlink(lockPath) }
            throw error
        } finally {
            await lock.close()
        }
    }

    private apply(record: RecordV1) {
        if (record.op === 'append') {
            const { id, ...payload } = record.message
            const chatId = payload.chat_id
            const messages = this.chats.get(chatId) ?? []
            const requests = this.requests.get(chatId) ?? new Map()
            if (id !== messages.length + 1 || requests.has(record.requestId)) throw new Error('Invalid message journal sequence')
            messages.push(record.message)
            requests.set(record.requestId, { id, payload: fingerprint(payload) })
            this.chats.set(chatId, messages)
            this.requests.set(chatId, requests)
        } else if (record.op === 'edit') {
            const message = this.chats.get(record.chatId)?.[record.id - 1]
            if (!message) throw new Error('Invalid message journal edit')
            message.text = record.text
            message.edited_at = record.at
            if (record.entities !== undefined) message.entities = record.entities
        } else throw new Error('Unknown message journal operation')
    }

    private async commit(record: RecordV1) {
        try {
            await this.file.appendFile(JSON.stringify(record) + '\n', 'utf8')
            await this.file.sync()
            this.apply(record)
        } catch (error) {
            this.failed = true
            throw error
        }
    }

    private write<T>(operation: () => Promise<T>): Promise<T> {
        if (this.closing) return Promise.reject(new Error('Message store closed'))
        const result = this.writes.then(() => {
            if (this.failed) throw new Error('Message store must be reopened after a write failure')
            return operation()
        })
        this.writes = result.then(() => {}, () => {})
        return result
    }

    append(requestId: string, input: NewMessage) {
        return this.appendResult(requestId, input).then((result) => result.id)
    }

    appendResult(requestId: string, input: NewMessage) {
        checkKey(requestId)
        checkKey(input?.chat_id)
        check(typeof input.text === 'string' && Number.isSafeInteger(input.time) && input.time >= 0 &&
            (input.sender_user_id == null || typeof input.sender_user_id === 'string') &&
            (input.system == null || typeof input.system === 'boolean'), 'Invalid message')
        checkEntities(input.entities)
        const message: NewMessage = { chat_id: input.chat_id, text: input.text, time: input.time,
            sender_user_id: input.sender_user_id ?? null, system: input.system ?? false,
            client_message_id: input.client_message_id ?? null,
            entities: (input.entities ?? []).map(({ type, offset, length, data }) => ({ type, offset, length, data })) }
        return this.write(async () => {
            const previous = this.requests.get(message.chat_id)?.get(requestId)
            if (previous) {
                check(previous.payload === fingerprint(message), 'Request ID already used with a different message')
                return { id: previous.id, created: false }
            }
            const id = (this.chats.get(message.chat_id)?.length ?? 0) + 1
            check(id <= 0xffffffff, 'Message ID limit reached')
            await this.commit({ op: 'append', requestId, message: { ...message, id } })
            return { id, created: true }
        })
    }

    async list(chatId: string, { before, after, limit = 20 }: MessagePage) {
        checkKey(chatId)
        check(Number.isSafeInteger(limit) && limit > 0 && limit <= 1000, 'Invalid message page size')
        check([before, after].every(id => id === undefined || (Number.isSafeInteger(id) && id >= 0)), 'Invalid message cursor')
        const messages = this.chats.get(chatId) ?? []
        if (before !== undefined) {
            const end = Math.max(0, Math.min(messages.length, before - 1))
            return structuredClone(messages.slice(Math.max(0, end - limit), end))
        }
        return structuredClone(after === undefined ? messages.slice(-limit) : messages.slice(after, after + limit))
    }

    async latest(chatIds: string[]) {
        check(Array.isArray(chatIds) && chatIds.length <= 250, 'Invalid chat batch')
        return chatIds.flatMap(chatId => {
            checkKey(chatId)
            const message = this.chats.get(chatId)?.at(-1)
            if (!message) return []
            const { id, chat_id, time, text, entities } = message
            return [structuredClone({ id, chat_id, time, text, entities })]
        })
    }

    edit(chatId: string, id: number, text: string, entities?: IMessageEntity[]) {
        checkKey(chatId)
        check(Number.isSafeInteger(id) && id > 0 && typeof text === 'string', 'Invalid message edit')
        checkEntities(entities)
        const copy = entities?.map(({ type, offset, length, data }) => ({ type, offset, length, data }))
        return this.write(async () => {
            if (!this.chats.get(chatId)?.[id - 1]) return
            await this.commit({ op: 'edit', chatId, id, text, entities: copy, at: Date.now() })
        })
    }

    close() {
        return this.closing ??= this.writes.then(async () => {
            await this.file.close()
            await unlink(this.lockPath)
        })
    }
}
