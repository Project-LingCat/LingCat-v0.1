import crypto from 'node:crypto'
import express from 'express'
import { Code, HTTP_CRYPTO_HEADERS, Package, SecureKey, buildHttpAad, fromBase64, openHttpPayload, randomSha256Salt, sealHttpPayload, toBase64 } from 'lingcat-protocol'
import type { HttpEnvelope } from 'lingcat-protocol'

export interface HttpCryptoSession {
    id: string
    keyClientToServer: Uint8Array
    keyServerToClient: Uint8Array
    expiresAt: number
    seen: Map<string, number>
}

export interface OpenedHttpRequest {
    session: HttpCryptoSession
    requestId: string
    timestamp: string
    method: string
    path: string
    plaintext: Uint8Array
}

const REQUEST_WINDOW_MS = 5 * 60 * 1000
const SESSION_TTL_MS = 30 * 60 * 1000

export default class HttpCryptoSessionStore {
    private sessions = new Map<string, HttpCryptoSession>()
    private timer: ReturnType<typeof setInterval>

    constructor(private serverPublicKey: Uint8Array, private serverPrivateKey: Uint8Array) {
        this.timer = setInterval(() => this.cleanup(), 60_000)
        this.timer.unref?.()
    }

    createSession(clientPublicKeyBase64: string) {
        const clientPublicKey = fromBase64(clientPublicKeyBase64)
        const keyPair = SecureKey.All_generateExchangeKeyPair()
        const sharedSecret = SecureKey.All_getSharedSecret(clientPublicKey, keyPair.privateKey)
        const salt = randomSha256Salt()
        const { keyRecv, keySend } = SecureKey.Server_hkdf(sharedSecret, salt)
        sharedSecret.fill(0)

        const session: HttpCryptoSession = {
            id: crypto.randomUUID(),
            keyClientToServer: keyRecv,
            keyServerToClient: keySend,
            expiresAt: Date.now() + SESSION_TTL_MS,
            seen: new Map(),
        }
        this.sessions.set(session.id, session)

        return {
            sessionId: session.id,
            salt: toBase64(salt),
            serverPublicKey: toBase64(keyPair.publicKey),
            messageToBeVerify: toBase64(SecureKey.Server_signCheckMessage(
                keyPair.publicKey,
                clientPublicKey,
                this.serverPrivateKey,
            )),
            expiresAt: session.expiresAt,
            protocolVersion: Package.PROTOCOL_VERSION,
            capabilities: ['client_message_id', 'message_paging', 'device_sessions'],
        }
    }

    open(req: express.Request): OpenedHttpRequest {
        const sessionId = req.get(HTTP_CRYPTO_HEADERS.session)
        const requestId = req.get(HTTP_CRYPTO_HEADERS.requestId)
        const timestamp = req.get(HTTP_CRYPTO_HEADERS.timestamp)
        if (!sessionId || !requestId || !timestamp) throw new Error('Missing encrypted request headers')

        const session = this.sessions.get(sessionId)
        if (!session) throw new Error('Unknown crypto session')
        if (session.expiresAt <= Date.now()) {
            this.sessions.delete(sessionId)
            throw new Error('Expired crypto session')
        }

        const now = Date.now()
        const sentAt = Number(timestamp)
        if (!Number.isFinite(sentAt) || Math.abs(now - sentAt) > REQUEST_WINDOW_MS)
            throw new Error('Invalid request timestamp')
        if (session.seen.has(requestId)) throw new Error('Replayed request')

        const method = req.method
        const path = req.path
        const aad = buildHttpAad({
            sessionId,
            method,
            path,
            requestId,
            timestamp,
            direction: 'client-to-server',
        })
        const plaintext = openHttpPayload(session.keyClientToServer, aad, req.body as HttpEnvelope)

        session.seen.set(requestId, now)
        for (const [id, at] of session.seen) {
            if (now - at > REQUEST_WINDOW_MS) session.seen.delete(id)
        }
        session.expiresAt = now + SESSION_TTL_MS

        return { session, requestId, timestamp, method, path, plaintext }
    }

    sealResponse(opened: OpenedHttpRequest, body: unknown) {
        const aad = buildHttpAad({
            sessionId: opened.session.id,
            method: opened.method,
            path: opened.path,
            requestId: opened.requestId,
            timestamp: opened.timestamp,
            direction: 'server-to-client',
        })
        return sealHttpPayload(
            opened.session.keyServerToClient,
            aad,
            new Uint8Array(Buffer.from(JSON.stringify(body), 'utf8')),
        )
    }

    closeSession(sessionId: string) {
        this.sessions.delete(sessionId)
    }

    private cleanup() {
        const now = Date.now()
        for (const [id, session] of this.sessions) {
            if (session.expiresAt <= now) this.sessions.delete(id)
        }
    }

    close() {
        clearInterval(this.timer)
        this.sessions.clear()
    }
}

export function createHttpCryptoRouter(store: HttpCryptoSessionStore) {
    const router = express.Router()
    router.post('/session', (req, res) => {
        try {
            const clientPublicKey = req.body?.clientPublicKey
            if (typeof clientPublicKey !== 'string' || !clientPublicKey)
                throw new Error('clientPublicKey must be a base64 string')
            res.setHeader('Cache-Control', 'no-store')
            res.json(store.createSession(clientPublicKey))
        } catch (error) {
            res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid handshake' })
        }
    })
    return router
}

export function httpCryptoMiddleware(store: HttpCryptoSessionStore) {
    return (req: express.Request, res: express.Response, next: express.NextFunction) => {
        let opened: OpenedHttpRequest
        try {
            opened = store.open(req)
        } catch (error) {
            return res.status(Code.UnAuthorized).json({ error: error instanceof Error ? error.message : 'Encrypted request rejected' })
        }

        res.locals.httpCrypto = opened
        try {
            req.body = JSON.parse(Buffer.from(opened.plaintext).toString('utf8'))
        } catch {
            req.body = undefined
        }

        res.json = ((body: unknown) => {
            res.type('application/json')
            res.send(JSON.stringify(store.sealResponse(opened, body)))
            return res
        }) as express.Response['json']
        next()
    }
}
