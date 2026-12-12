import {
    HTTP_CRYPTO_HEADERS,
    SecureKey,
    buildHttpAad,
    fromBase64,
    openHttpPayload,
    randomHttpRequestId,
    sealHttpPayload,
    toBase64,
} from 'lingcat-protocol'
import type { HttpEnvelope } from 'lingcat-protocol'

export interface HttpCryptoResponse<T = unknown> {
    status: number
    body: T
}

export default class HttpCryptoClient {
    private sessionId?: string
    private keyClientToServer?: Uint8Array
    private keyServerToClient?: Uint8Array
    private expiresAt = 0

    constructor(private baseUrl: string, private serverPublicKey: Uint8Array) {}

    async handshake() {
        const keyPair = SecureKey.All_generateExchangeKeyPair()
        const response = await fetch(this.baseUrl.replace(/\/+$/, '') + '/api/v1/crypto/session', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ clientPublicKey: toBase64(keyPair.publicKey) }),
        })
        if (!response.ok) throw new Error('Crypto handshake failed: HTTP ' + response.status)

        const result = await response.json() as {
            sessionId: string
            salt: string
            serverPublicKey: string
            messageToBeVerify: string
            expiresAt: number
        }
        const serverEphemeralPublicKey = fromBase64(result.serverPublicKey)
        const verified = SecureKey.Client_checkSignedMessage(
            fromBase64(result.messageToBeVerify),
            serverEphemeralPublicKey,
            keyPair.publicKey,
            this.serverPublicKey,
        )
        if (!verified) throw new Error('Crypto handshake signature verification failed')

        const sharedSecret = SecureKey.All_getSharedSecret(serverEphemeralPublicKey, keyPair.privateKey)
        const { keyRecv, keySend } = SecureKey.Client_hkdf(sharedSecret, fromBase64(result.salt))
        sharedSecret.fill(0)

        this.sessionId = result.sessionId
        this.keyClientToServer = keySend
        this.keyServerToClient = keyRecv
        this.expiresAt = result.expiresAt
    }

    async request<T = unknown>(method: string, path: string, body?: unknown): Promise<HttpCryptoResponse<T>> {
        if (!this.sessionId || !this.keyClientToServer || !this.keyServerToClient || this.expiresAt <= Date.now())
            await this.handshake()

        const sessionId = this.sessionId!
        const requestId = randomHttpRequestId()
        const timestamp = String(Date.now())
        const upperMethod = method.toUpperCase()
        const requestAad = buildHttpAad({ sessionId, method: upperMethod, path, requestId, timestamp, direction: 'client-to-server' })
        const plaintext = new Uint8Array(Buffer.from(JSON.stringify(body ?? {}), 'utf8'))
        const envelope = sealHttpPayload(this.keyClientToServer!, requestAad, plaintext)

        const response = await fetch(this.baseUrl.replace(/\/+$/, '') + path, {
            method: upperMethod,
            headers: {
                'content-type': 'application/json',
                [HTTP_CRYPTO_HEADERS.session]: sessionId,
                [HTTP_CRYPTO_HEADERS.requestId]: requestId,
                [HTTP_CRYPTO_HEADERS.timestamp]: timestamp,
            },
            body: JSON.stringify(envelope),
        })

        const responseEnvelope = await response.json() as HttpEnvelope
        try {
            const responseAad = buildHttpAad({ sessionId, method: upperMethod, path, requestId, timestamp, direction: 'server-to-client' })
            const plain = openHttpPayload(this.keyServerToClient!, responseAad, responseEnvelope)
            const parsed = JSON.parse(Buffer.from(plain).toString('utf8')) as T
            if (!response.ok) throw Object.assign(new Error('HTTP ' + response.status), { status: response.status, body: parsed })
            return { status: response.status, body: parsed }
        } catch (error) {
            if (!response.ok) throw Object.assign(new Error('HTTP ' + response.status), { status: response.status, body: responseEnvelope })
            throw error
        }
    }

    async get<T = unknown>(path: string) {
        return await this.request<T>('GET', path)
    }

    async post<T = unknown>(path: string, body?: unknown) {
        return await this.request<T>('POST', path, body)
    }
}
