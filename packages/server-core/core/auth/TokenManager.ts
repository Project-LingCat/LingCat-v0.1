import jwt from 'jsonwebtoken'
import { Code } from 'lingcat-protocol'
import crypto from 'node:crypto'
import { config } from '../../config.ts'
import UserDataBase from '../../modules/users/data/UserDataBase.ts'
import DeviceSessionDataBase from '../../modules/users/data/DeviceSessionDataBase.ts'
import { db } from '../database/db.ts'

export type TokenType = 'access' | 'file_upload' | 'file_upload_session' | 'file_access' | 'change_password'

export interface SessionTokens {
    sessionId: string
    deviceId?: string | null
    accessToken: string
    refreshToken: string
    expiresAt: number
    accessExpiresAt: number
}

const secret = config.token_secret ? Buffer.from(config.token_secret) : crypto.randomBytes(16)

export default class TokenManager {
    static signAccessTokenForUser(user_id: string) {
        return jwt.sign({
            user_id,
            type: 'access',
        }, secret, {
            expiresIn: '30d',
        })
    }

    static signSessionAccessToken(user_id: string, session_id: string, device_id?: string | null) {
        return jwt.sign({
            user_id,
            session_id,
            device_id,
            jti: crypto.randomUUID(),
            type: 'access',
        }, secret, {
            expiresIn: config.session_access_token_ttl_seconds ?? 3600,
        })
    }

    static async createSession(user_id: string, session_id = crypto.randomUUID(), device_id?: string | null, device_name?: string): Promise<SessionTokens> {
        const now = Date.now()
        const refreshTtl = (config.refresh_token_ttl_seconds ?? 30 * 24 * 60 * 60) * 1000
        const expiresAt = now + refreshTtl

        await DeviceSessionDataBase.createOrUpdateSession(session_id, user_id, device_id, expiresAt)
        await DeviceSessionDataBase.ensureDevice(user_id, device_id, device_name)

        const refresh = await this.createRefreshToken(user_id, session_id, device_id, expiresAt)
        const accessExpiresAt = now + (config.session_access_token_ttl_seconds ?? 3600) * 1000
        return {
            sessionId: session_id,
            deviceId: device_id ?? null,
            accessToken: this.signSessionAccessToken(user_id, session_id, device_id),
            refreshToken: refresh.token,
            expiresAt: refresh.expiresAt,
            accessExpiresAt,
        }
    }

    static async refreshSession(refreshToken: string): Promise<SessionTokens> {
        const hash = this.hashRefreshToken(refreshToken)
        try {
            return await db.transaction(async (trx) => {
                const now = Date.now()
                const record = await DeviceSessionDataBase.findRefreshTokenByHash(hash, trx)
                if (!record || record.revoked_at || record.expires_at <= now)
                    throw 'Refresh token is invalid or expired'

                const session = await trx('DeviceSessions').where({ id: record.session_id }).first()
                if (!session || session.revoked_at || session.expires_at <= now)
                    throw 'Device session is invalid or expired'

                const refreshTtl = (config.refresh_token_ttl_seconds ?? 30 * 24 * 60 * 60) * 1000
                const expiresAt = now + refreshTtl
                const next = await this.createRefreshToken(record.user_id, record.session_id, record.device_id, expiresAt, trx)
                const revoked = await DeviceSessionDataBase.revokeRefreshToken(record.id, next.id, now, trx)
                if (!revoked) throw 'Refresh token was already used'

                await trx('DeviceSessions').where({ id: record.session_id }).update({
                    last_seen_at: now,
                    expires_at: Math.max(session.expires_at, expiresAt),
                })

                return {
                    sessionId: record.session_id,
                    deviceId: record.device_id ?? null,
                    accessToken: this.signSessionAccessToken(record.user_id, record.session_id, record.device_id),
                    refreshToken: next.token,
                    expiresAt,
                    accessExpiresAt: now + (config.session_access_token_ttl_seconds ?? 3600) * 1000,
                }
            })
        } catch (e) {
            throw { message: '令牌错误!', cause: e, code: Code.UnAuthorized }
        }
    }

    static async revokeSession(session_id: string) {
        await DeviceSessionDataBase.revokeSession(session_id)
    }

    private static hashRefreshToken(token: string) {
        return crypto.createHash('sha256').update(token).digest('hex')
    }

    private static async createRefreshToken(
        user_id: string,
        session_id: string,
        device_id: string | null | undefined,
        expiresAt: number,
        trx = db,
    ) {
        const token = crypto.randomBytes(32).toString('hex')
        const id = crypto.randomUUID()
        await DeviceSessionDataBase.createRefreshToken({
            id,
            session_id,
            user_id,
            device_id: device_id ?? null,
            token_hash: this.hashRefreshToken(token),
            created_at: Date.now(),
            expires_at: expiresAt,
        }, trx)
        return { id, token, expiresAt }
    }
    static signFileUploadTokenForUser(user_id: string) {
        return jwt.sign({
            user_id,
            type: 'file_upload',
        }, secret, {
            expiresIn: '1h',
        })
    }
    static signFileUploadSessionTokenForUser(user_id: string, upload_id: string) {
        return jwt.sign({
            user_id,
            upload_id,
            type: 'file_upload_session',
        }, secret, {
            expiresIn: '24h',
        })
    }
    static signFileAccessTokenForUser(user_id: string, file_hash?: string) {
        return jwt.sign({
            user_id,
            file_hash,
            type: 'file_access',
        }, secret, {
            expiresIn: '1h',
        })
    }
    static signChangePasswordTokenForUser(user_id: string) {
        return jwt.sign({
            user_id,
            type: 'change_password',
        }, secret, {
            expiresIn: '5m',
        })
    }

    static async verifyAccessToken(token: string, user_id?: string) {
        return await TokenManager.verifyToken(token, 'access', user_id) as { user_id: string, type: 'access', session_id?: string, device_id?: string | null }
    }

    static async verifyFileUploadSessionToken(token: string, user_id?: string, upload_id?: string) {
        const t = await TokenManager.verifyToken(token, 'file_upload_session', user_id) as any
        if (upload_id && t.upload_id !== upload_id) {
            throw { message: 'Token upload_id mismatch', code: Code.UnAuthorized }
        }
        return t
    }
    static async verifyFileUploadToken(token: string, user_id?: string) {
        return await TokenManager.verifyToken(token, 'file_upload', user_id) as { user_id: string, type: 'file_upload' }
    }

    static async verifyFileAccessToken(token: string, user_id?: string) {
        return await TokenManager.verifyToken(token, 'file_access', user_id) as { user_id: string, type: 'file_access', file_hash: string | undefined }
    }
    static async verifyChangePasswordToken(token: string, user_id?: string) {
        return await TokenManager.verifyToken(token, 'change_password', user_id) as { user_id: string, type: 'change_password' }
    }

    static async verifyToken(token: string, type: TokenType, user_id?: string) {
        try {
            const t = jwt.verify(token, secret) as any
            if (t.user_id != user_id && user_id != null)
                throw "需要验证用户, 但用户 ID 与令牌不配对!"
            if (t.type != type)
                throw "令牌类型不匹配! 期待 " + type + ", 得到 " + t.type
            if (!await UserDataBase.queryUserById(t.user_id))
                throw "User " + t.user_id + " doesn\'t exists"
            if (type === 'access' && typeof t.session_id === 'string') {
                if (!await DeviceSessionDataBase.isActive(t.session_id))
                    throw "Device session is revoked or expired"
            }
            return t
        } catch (e) {
            throw {
                message: '令牌错误!',
                cause: e,
                code: Code.UnAuthorized,
            }
        }
    }
}
