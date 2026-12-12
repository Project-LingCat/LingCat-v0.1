import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { once } from 'node:events'
import express from 'express'
import { test } from 'node:test'
import { SecureKey } from 'lingcat-protocol'
import HttpCryptoSessionStore, { createHttpCryptoRouter, httpCryptoMiddleware } from '../packages/server-core/core/http/HttpCryptoSession.ts'
import HttpCryptoClient from '../packages/client-protocol/HttpCryptoClient.ts'

test('HTTP crypto session encrypts requests and responses and rejects unencrypted access', async t => {
    const serverKeys = SecureKey.Server_generateLongTermKeyPair()
    const store = new HttpCryptoSessionStore(serverKeys.publicKey, serverKeys.privateKey)
    const app = express()
    app.use(express.json({ limit: '1mb' }))
    app.use('/api/v1/crypto', createHttpCryptoRouter(store))
    app.post('/api/v1/echo', httpCryptoMiddleware(store), (req, res) => {
        res.json({ ok: true, echo: req.body })
    })

    const server = createServer(app)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => new Promise<void>((resolve) => {
        store.close()
        server.close(() => resolve())
        server.closeAllConnections()
    }))

    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const client = new HttpCryptoClient(baseUrl, serverKeys.publicKey)
    await client.handshake()
    const response = await client.post<{ ok: boolean, echo: { hello: string } }>('/api/v1/echo', { hello: 'world' })
    assert.deepEqual(response.body, { ok: true, echo: { hello: 'world' } })

    const plain = await fetch(baseUrl + '/api/v1/echo', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ hello: 'world' }),
    })
    assert.equal(plain.status, 401)
})
