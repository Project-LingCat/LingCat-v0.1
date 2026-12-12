import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { test } from 'node:test'

test('notification store lists, counts and marks notifications read', async t => {
    const dir = await mkdtemp(join(tmpdir(), 'lingcat-notifications-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const database = new URL('../packages/server-core/core/database/', import.meta.url)
    const notifications = new URL('../packages/server-core/modules/notifications/', import.meta.url)
    const source = `
        import assert from 'node:assert/strict';
        const { runMigrations } = await import(${JSON.stringify(new URL('migrate.ts', database))});
        const { db } = await import(${JSON.stringify(new URL('db.ts', database))});
        const { NotificationDataBase } = await import(${JSON.stringify(new URL('index.ts', notifications))});
        try {
            await runMigrations();
            await db('Users').insert({ id: 'u1', username: 'u1', nickname: 'U1', password: 'p', created_at: 1 });
            await NotificationDataBase.create({ user_id: 'u1', type: 'security', title: '新设备登录', body: 'Web' });
            const list = await NotificationDataBase.list('u1');
            assert.equal(list.length, 1);
            assert.equal(await NotificationDataBase.unreadCount('u1'), 1);
            assert.equal(await NotificationDataBase.markRead('u1', [], true), 0);
            assert.equal((await NotificationDataBase.list('u1'))[0].read_at != null, true);
        } finally { await db.destroy(); }
    `
    await promisify(execFile)(process.execPath, [...process.execArgv, '--input-type=module', '--eval', source], {
        cwd: dir, timeout: 10000,
    })
})
