import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { test } from 'node:test'

test('HTTP API v1 supports encrypted auth, session refresh and health checks', async t => {
    const dir = await mkdtemp(join(tmpdir(), 'lingcat-http-api-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const root = new URL('../', import.meta.url)
    const database = new URL('packages/server-core/core/database/', root)
    const users = new URL('packages/server-core/modules/users/data/', root)
    const notifications = new URL('packages/server-core/modules/notifications/', root)
    const http = new URL('packages/server-core/core/http/', root)
    const clientProtocol = new URL('packages/client-protocol/', root)
    const source = `
        import assert from 'node:assert/strict';
        import { createServer } from 'node:http';
        import { once } from 'node:events';
        import { createRequire } from 'node:module';
        const require = createRequire(${JSON.stringify(new URL('package.json', root))});
        const express = require('express');
        const { runMigrations } = await import(${JSON.stringify(new URL('migrate.ts', database))});
        const { db } = await import(${JSON.stringify(new URL('db.ts', database))});
        const { default: Users } = await import(${JSON.stringify(new URL('UserDataBase.ts', users))});
        const { default: Notifications } = await import(${JSON.stringify(new URL('NotificationDataBase.ts', notifications))});
        const { default: HttpCryptoSessionStore } = await import(${JSON.stringify(new URL('HttpCryptoSession.ts', http))});
        const { createHttpCryptoRouter } = await import(${JSON.stringify(new URL('HttpCryptoSession.ts', http))});
        const { default: registerHttpApiV1 } = await import(${JSON.stringify(new URL('HttpApiV1.ts', http))});
        const { default: HttpCryptoClient } = await import(${JSON.stringify(new URL('HttpCryptoClient.ts', clientProtocol))});
        const { SecureKey } = await import(${JSON.stringify(new URL('packages/protocol/main.ts', root))});
        try {
            await runMigrations();
            const account = 'http' + Date.now();
            const userId = await Users.createUser({ username: account, nickname: 'HTTP', password: 'pw' });
            const keys = SecureKey.Server_generateLongTermKeyPair();
            const store = new HttpCryptoSessionStore(keys.publicKey, keys.privateKey);
            const app = express();
            app.use(express.json({ limit: '1mb' }));
            app.use('/api/v1/crypto', createHttpCryptoRouter(store));
            registerHttpApiV1(app, store);
            const server = createServer(app);
            server.listen(0, '127.0.0.1');
            await once(server, 'listening');
            const baseUrl = 'http://127.0.0.1:' + server.address().port;
            try {
                const client = new HttpCryptoClient(baseUrl, keys.publicKey);
                await client.handshake();
                const login = await client.post('/api/v1/auth/login', { account, password: 'pw', sessionId: 's1', deviceId: 'd1', deviceName: 'HTTP test' });
                assert.equal(login.body.userId, userId);
                assert.equal(login.body.sessionId, 's1');
                assert.ok(login.body.accessToken && login.body.refreshToken);

                await client.post('/api/v1/auth/login', { account, password: 'pw', sessionId: 's1', deviceId: 'd1', deviceName: 'HTTP test' });
                assert.equal((await Notifications.list(userId)).filter(n => n.type === 'security').length, 1);

                await client.post('/api/v1/auth/login', { account, password: 'pw', sessionId: 's2', deviceId: 'd2', deviceName: 'Second device' });
                const security = (await Notifications.list(userId)).filter(n => n.type === 'security');
                assert.equal(security.length, 2);
                assert.equal(security[0].title, '新设备登录');

                const me = await client.post('/api/v1/auth/me', { accessToken: login.body.accessToken });
                assert.equal(me.body.id, userId);
                assert.equal(me.body.nickname, 'HTTP');

                const refreshed = await client.post('/api/v1/auth/refresh', { refreshToken: login.body.refreshToken });
                assert.equal(refreshed.body.sessionId, 's1');
                assert.notEqual(refreshed.body.refreshToken, login.body.refreshToken);

                const ticket = await client.post('/api/v1/files/upload-ticket', { accessToken: login.body.accessToken });
                assert.ok(ticket.body.token);
                assert.equal(ticket.body.url, '/upload_file');

                await client.post('/api/v1/auth/logout', { accessToken: refreshed.body.accessToken, sessionId: 's1' });
                await assert.rejects(
                    client.post('/api/v1/auth/refresh', { refreshToken: refreshed.body.refreshToken }),
                    (e) => e.status === 401,
                );

                const health = await fetch(baseUrl + '/healthz');
                assert.equal(health.status, 200);
                assert.equal((await health.json()).ok, true);

                const webhook = await fetch(baseUrl + '/api/v1/calls/livekit/webhook', {
                    method: 'POST', headers: { 'content-type': 'application/webhook+json' }, body: '{}',
                });
                assert.equal(webhook.status, 503);
            } finally {
                store.close();
                await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
            }
        } finally { await db.destroy(); }
    `
    await promisify(execFile)(process.execPath, [...process.execArgv, '--input-type=module', '--eval', source], {
        cwd: dir, timeout: 15000,
    })
})
