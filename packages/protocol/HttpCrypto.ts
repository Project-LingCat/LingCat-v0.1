import sodium from 'libsodium-wrappers-sumo'

await sodium.ready

const AEAD_TAG_BYTES = 16

export const HTTP_CRYPTO_HEADERS = {
    session: 'x-lingcat-session',
    requestId: 'x-lingcat-request-id',
    timestamp: 'x-lingcat-timestamp',
} as const

export interface HttpEnvelope {
    iv: string
    ciphertext: string
    tag: string
}

export interface HttpAadInput {
    sessionId: string
    method: string
    path: string
    requestId: string
    timestamp: string
    direction: 'client-to-server' | 'server-to-client'
}

export function toBase64(value: Uint8Array) {
    return sodium.to_base64(value, sodium.base64_variants.ORIGINAL)
}

export function fromBase64(value: string) {
    return sodium.from_base64(value, sodium.base64_variants.ORIGINAL)
}

export function randomHttpRequestId() {
    return sodium.to_hex(sodium.randombytes_buf(16))
}

export function buildHttpAad(input: HttpAadInput) {
    return sodium.from_string([
        'lingcat-http-v1',
        input.sessionId,
        input.method.toUpperCase(),
        input.path,
        input.requestId,
        input.timestamp,
        input.direction,
    ].join('\n'))
}

export function sealHttpPayload(key: Uint8Array, aad: Uint8Array, plaintext: Uint8Array): HttpEnvelope {
    const iv = sodium.randombytes_buf(sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES)
    const combined = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(plaintext, aad, null, iv, key)
    return {
        iv: toBase64(iv),
        ciphertext: toBase64(combined.slice(0, combined.length - AEAD_TAG_BYTES)),
        tag: toBase64(combined.slice(combined.length - AEAD_TAG_BYTES)),
    }
}

export function openHttpPayload(key: Uint8Array, aad: Uint8Array, envelope: HttpEnvelope) {
    if (!envelope || typeof envelope.iv !== 'string' || typeof envelope.ciphertext !== 'string' || typeof envelope.tag !== 'string')
        throw new Error('Invalid encrypted envelope')

    const iv = fromBase64(envelope.iv)
    const ciphertext = fromBase64(envelope.ciphertext)
    const tag = fromBase64(envelope.tag)
    if (iv.length !== sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES || tag.length !== AEAD_TAG_BYTES)
        throw new Error('Invalid encrypted envelope')

    const combined = new Uint8Array(ciphertext.length + tag.length)
    combined.set(ciphertext, 0)
    combined.set(tag, ciphertext.length)
    return sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(null, combined, aad, iv, key)
}
