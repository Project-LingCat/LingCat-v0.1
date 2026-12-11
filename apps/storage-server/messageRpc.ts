import { createHash, timingSafeEqual } from 'node:crypto'
import express from 'express'
import { check, MESSAGE_RPC_PREFIX, StorageInputError, type MessageStore } from 'lingcat-server-storage-api'

const digest = (value: string) => createHash('sha256').update(value).digest()

export function createMessageRpcApp(store: MessageStore, token: string) {
    check(token.length >= 32, 'Storage RPC token must be at least 32 characters')
    const app = express()
    const expected = digest(`Bearer ${token}`)
    const rpc = express.Router()
    rpc.use((req, res, next) => {
        if (!timingSafeEqual(digest(req.get('authorization') ?? ''), expected)) {
            res.status(401).json({ error: 'Unauthorized' })
        } else next()
    })
    rpc.use(express.json({ limit: '1mb' }))
    rpc.post('/:operation', async (req, res) => {
        const body = req.body
        check(body && typeof body === 'object' && !Array.isArray(body), 'Invalid request body')
        let result: unknown
        switch (req.params.operation) {
            case 'append': result = await store.append(body.requestId, body.message); break
            case 'append-result': result = await store.appendResult(body.requestId, body.message); break
            case 'list':
                check(body.page && typeof body.page === 'object' && !Array.isArray(body.page), 'Invalid message page')
                result = await store.list(body.chatId, body.page)
                break
            case 'latest': result = await store.latest(body.chatIds); break
            case 'edit': await store.edit(body.chatId, body.id, body.text, body.entities); result = null; break
            default: res.sendStatus(404); return
        }
        res.json({ result })
    })
    const onError: express.ErrorRequestHandler = (error, _req, res, _next) => {
        if (error instanceof StorageInputError) res.status(400).json({ error: error.message })
        else if (error.status === 413) res.status(413).json({ error: 'Request too large' })
        else if (error.status === 400) res.status(400).json({ error: 'Invalid JSON' })
        else {
            console.error('[Storage RPC]', error)
            res.status(500).json({ error: 'Storage operation failed' })
        }
    }
    rpc.use(onError)
    app.use(MESSAGE_RPC_PREFIX, rpc)
    return app
}
