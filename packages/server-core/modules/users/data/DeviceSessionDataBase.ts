import type { Knex } from 'knex'
import { db } from '../../../core/database/db.ts'

export interface IDevice {
    id: string
    user_id: string
    name?: string | null
    created_at: number
    last_seen_at: number
}

export interface IDeviceSession {
    id: string
    user_id: string
    device_id?: string | null
    created_at: number
    last_seen_at: number
    expires_at: number
    revoked_at?: number | null
}

export interface IRefreshToken {
    id: string
    session_id: string
    user_id: string
    device_id?: string | null
    token_hash: string
    created_at: number
    expires_at: number
    revoked_at?: number | null
    replaced_by?: string | null
}

export default class DeviceSessionDataBase {
    static async ensureDevice(user_id: string, device_id?: string | null, name?: string, trx: Knex | Knex.Transaction = db) {
        if (!device_id) return
        const now = Date.now()
        await trx<IDevice>('Devices')
            .insert({ id: device_id, user_id, name: name ?? null, created_at: now, last_seen_at: now })
            .onConflict('id')
            .ignore()
        await trx<IDevice>('Devices').where({ id: device_id }).update({ last_seen_at: now })
    }

    static async createOrUpdateSession(session_id: string, user_id: string, device_id?: string | null, expires_at = Date.now() + 30 * 24 * 60 * 60 * 1000) {
        const now = Date.now()
        await db.transaction(async (trx) => {
            await this.ensureDevice(user_id, device_id, undefined, trx)
            await trx<IDeviceSession>('DeviceSessions')
                .insert({
                    id: session_id,
                    user_id,
                    device_id: device_id ?? null,
                    created_at: now,
                    last_seen_at: now,
                    expires_at,
                })
                .onConflict('id')
                .ignore()
            await trx<IDeviceSession>('DeviceSessions')
                .where({ id: session_id })
                .update({
                    device_id: device_id ?? null,
                    last_seen_at: now,
                    expires_at,
                })
        })
    }

    static async touchSession(session_id: string, at = Date.now()) {
        await db<IDeviceSession>('DeviceSessions').where({ id: session_id }).update({ last_seen_at: at })
    }

    static async getSession(session_id: string) {
        return await db<IDeviceSession>('DeviceSessions').where({ id: session_id }).first()
    }

    static async isActive(session_id: string, at = Date.now()) {
        const session = await this.getSession(session_id)
        return !!session && !session.revoked_at && session.expires_at > at
    }

    static async revokeSession(session_id: string, at = Date.now()) {
        await db.transaction(async (trx) => {
            await trx<IDeviceSession>('DeviceSessions')
                .where({ id: session_id })
                .update({ revoked_at: at })
            await trx<IRefreshToken>('RefreshTokens')
                .where({ session_id })
                .whereNull('revoked_at')
                .update({ revoked_at: at })
        })
    }

    static async createRefreshToken(token: IRefreshToken, trx: Knex | Knex.Transaction = db) {
        await trx<IRefreshToken>('RefreshTokens').insert(token)
    }

    static async findRefreshTokenByHash(token_hash: string, trx: Knex | Knex.Transaction = db) {
        return await trx<IRefreshToken>('RefreshTokens').where({ token_hash }).first()
    }

    static async revokeRefreshToken(id: string, replaced_by: string | null, at: number, trx: Knex | Knex.Transaction = db) {
        return await trx<IRefreshToken>('RefreshTokens')
            .where({ id })
            .whereNull('revoked_at')
            .update({ revoked_at: at, replaced_by })
    }
}
