import express from 'express'
import { WebhookReceiver } from 'livekit-server-sdk'
import { Code } from 'lingcat-protocol'
import type { HttpUser, HttpSessionResponse, HttpFileTicket } from 'lingcat-protocol'
import { config } from '../../config.ts'
import { checkDatabase } from '../database/db.ts'
import { MeetingDataBase } from '../../modules/calls/index.ts'
import { DeviceSessionDataBase, UserDataBase } from '../../modules/users/index.ts'
import { NotificationService } from '../../modules/notifications/index.ts'
import TokenManager from '../auth/TokenManager.ts'
import type HttpCryptoSessionStore from './HttpCryptoSession.ts'
import { httpCryptoMiddleware } from './HttpCryptoSession.ts'
import { invalidateMeetingParticipants } from '../../modules/calls/MeetingApi.ts'

function accessTokenFrom(req: express.Request) {
    const header = req.get('authorization')
    if (header?.startsWith('Bearer ')) return header.slice(7)
    const body = req.body as any
    return typeof body?.accessToken === 'string' ? body.accessToken : undefined
}

async function userIdFrom(req: express.Request) {
    const token = accessTokenFrom(req)
    if (!token) throw { status: Code.UnAuthorized, message: 'Missing access token' }
    return (await TokenManager.verifyAccessToken(token)).user_id
}

function route(handler: (req: express.Request, res: express.Response) => Promise<void>) {
    return async (req: express.Request, res: express.Response) => {
        try {
            await handler(req, res)
        } catch (error: any) {
            const status = typeof error?.status === 'number' ? error.status : (typeof error?.code === 'number' ? error.code : 500)
            res.status(status).json({ error: error?.message || String(error) })
        }
    }
}

export default function registerHttpApiV1(app: express.Express, crypto: HttpCryptoSessionStore) {
    const encrypted = httpCryptoMiddleware(crypto)

    app.get('/healthz', (req, res) => {
        res.json({ ok: true, uptime: process.uptime() })
    })
    app.get('/readyz', route(async (req, res) => {
        await checkDatabase()
        res.json({ ok: true })
    }))

    app.post('/api/v1/auth/login', encrypted, route(async (req, res) => {
        const { account, password, sessionId, deviceId, deviceName } = req.body as any
        if (typeof account !== 'string' || typeof password !== 'string' || !account || !password) {
            res.status(400).json({ error: 'account and password are required' })
            return
        }

        const user = await UserDataBase.queryUserByAccount(account)
        if (!user || user.password !== UserDataBase.hashifyPassword(password)) {
            res.status(401).json({ error: 'Invalid account or password' })
            return
        }

        const existing = sessionId ? await DeviceSessionDataBase.getSession(sessionId) : undefined
        const knownDevice = await DeviceSessionDataBase.hasActiveDevice(user.id, deviceId)
        const tokens = await TokenManager.createSession(user.id, sessionId, deviceId, deviceName)
        if ((!existing || existing.revoked_at || existing.user_id !== user.id) && !knownDevice) {
            await NotificationService.security(user.id, '新设备登录', deviceName || deviceId || sessionId)
        }
        const body: HttpSessionResponse = { userId: user.id, ...tokens }
        res.json(body)
    }))

    app.post('/api/v1/auth/refresh', encrypted, route(async (req, res) => {
        const { refreshToken } = req.body as any
        if (typeof refreshToken !== 'string' || !refreshToken) {
            res.status(400).json({ error: 'refreshToken is required' })
            return
        }
        const body: HttpSessionResponse = await TokenManager.refreshSession(refreshToken)
        res.json(body)
    }))

    app.post('/api/v1/auth/logout', encrypted, route(async (req, res) => {
        const payload = await TokenManager.verifyAccessToken(accessTokenFrom(req) || '')
        const requested = (req.body as any)?.sessionId
        const sessionId = typeof requested === 'string' && requested ? requested : payload.session_id
        if (!sessionId) {
            res.status(400).json({ error: 'sessionId is required' })
            return
        }
        if (payload.session_id && payload.session_id !== sessionId) {
            res.status(403).json({ error: 'Session does not match access token' })
            return
        }
        await TokenManager.revokeSession(sessionId)
        res.json({ ok: true })
    }))

    app.post('/api/v1/auth/me', encrypted, route(async (req, res) => {
        const user = await UserDataBase.queryUserById(await userIdFrom(req))
        if (!user) {
            res.status(404).json({ error: 'User not found' })
            return
        }
        const body: HttpUser = {
            id: user.id,
            username: user.username,
            nickname: user.nickname,
            description: user.description,
            avatarFileHash: user.avatar_file_hash,
        }
        res.json(body)
    }))

    app.post('/api/v1/files/upload-ticket', encrypted, route(async (req, res) => {
        const userId = await userIdFrom(req)
        const body: HttpFileTicket = {
            token: TokenManager.signFileUploadTokenForUser(userId),
            url: '/upload_file',
            header: 'token',
        }
        res.json(body)
    }))

    app.post('/api/v1/files/access-ticket', encrypted, route(async (req, res) => {
        const userId = await userIdFrom(req)
        const hash = (req.body as any)?.hash
        const body: HttpFileTicket = {
            token: TokenManager.signFileAccessTokenForUser(userId, typeof hash === 'string' ? hash : undefined),
            baseUrl: '/uploaded_files',
            query: 'file_access_token',
        }
        res.json(body)
    }))

    app.post('/api/v1/calls/livekit/webhook', express.text({ type: 'application/webhook+json' }), route(async (req, res) => {
        if (!config.livekit_enabled || !config.livekit_api_key || !config.livekit_api_secret) {
            res.status(503).json({ error: 'LiveKit is not enabled' })
            return
        }

        const receiver = new WebhookReceiver(config.livekit_api_key, config.livekit_api_secret)
        const body = typeof req.body === 'string' ? req.body : Buffer.from(req.body ?? '').toString('utf8')
        const event = await receiver.receive(body, req.get('authorization'))
        const eventName = String(event.event)
        const room = (event as any).room?.name as string | undefined

        if (room && (eventName === 'participant_joined' || eventName === 'participant_left' || eventName === 'participant_connection_aborted'))
            invalidateMeetingParticipants(room)
        if (room && eventName === 'room_finished') {
            invalidateMeetingParticipants(room)
            const meeting = await MeetingDataBase.findByRoom(room)
            if (meeting) await MeetingDataBase.remove(meeting.id)
        }

        res.json({ ok: true })
    }))
}
