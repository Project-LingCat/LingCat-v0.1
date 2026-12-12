import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { test } from 'node:test'

test('device session tokens rotate and revoke refresh tokens', async t => {
    const dir = await mkdtemp(join(tmpdir(), 'lingcat-session-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const database = new URL('../packages/server-core/core/database/', import.meta.url)
    const users = new URL('../packages/server-core/modules/users/data/', import.meta.url)
    const auth = new URL('../packages/server-core/core/auth/', import.meta.url)
    const source = `
        import assert from 'node:assert/strict';
        const { runMigrations } = await import(${JSON.stringify(new URL('migrate.ts', database))});
        const { db } = await import(${JSON.stringify(new URL('db.ts', database))});
        const { default: Sessions } = await import(${JSON.stringify(new URL('DeviceSessionDataBase.ts', users))});
        const { default: TokenManager } = await import(${JSON.stringify(new URL('TokenManager.ts', auth))});
        try {
            await runMigrations();
            await db('Users').insert({ id: 'u1', username: 'u1', nickname: 'U1', password: 'p', created_at: 1 });

            const first = await TokenManager.createSession('u1', 's1', 'd1', 'Test device');
            assert.equal(first.sessionId, 's1');
            assert.equal(first.deviceId, 'd1');
            assert.equal(await Sessions.isActive('s1'), true);
            const payload = await TokenManager.verifyAccessToken(first.accessToken);
            assert.equal(payload.session_id, 's1');
            assert.equal(payload.device_id, 'd1');

            const second = await TokenManager.refreshSession(first.refreshToken);
            assert.equal(second.sessionId, 's1');
            assert.notEqual(second.refreshToken, first.refreshToken);
            await assert.rejects(TokenManager.refreshSession(first.refreshToken), (e) => e.code === 401);
            const refreshedPayload = await TokenManager.verifyAccessToken(second.accessToken);
            assert.equal(refreshedPayload.session_id, 's1');

            await TokenManager.revokeSession('s1');
            assert.equal(await Sessions.isActive('s1'), false);
            await assert.rejects(TokenManager.verifyAccessToken(second.accessToken), (e) => e.code === 401);
            await assert.rejects(TokenManager.refreshSession(second.refreshToken), (e) => e.code === 401);
            await assert.rejects(TokenManager.refreshSession('not-a-token'), (e) => e.code === 401);

            const current = await TokenManager.createSession('u1', 'current')
            const other = await TokenManager.createSession('u1', 'other')
            const revoked = await Sessions.revokeOtherSessions('u1', 'current')
            assert.deepEqual(revoked, ['other'])
            assert.equal(await Sessions.isActive('current'), true)
            assert.equal(await Sessions.isActive('other'), false)
            await assert.rejects(TokenManager.verifyAccessToken(other.accessToken), (e) => e.code === 401)
            await assert.rejects(TokenManager.refreshSession(other.refreshToken), (e) => e.code === 401)
            assert.equal((await TokenManager.verifyAccessToken(current.accessToken)).session_id, 'current')
        } finally { await db.destroy(); }
    `
    await promisify(execFile)(process.execPath, [...process.execArgv, '--input-type=module', '--eval', source], {
        cwd: dir, timeout: 10000,
    })
})
