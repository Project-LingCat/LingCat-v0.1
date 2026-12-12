import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { test } from 'node:test'

test('offline message creates a notification and mark-read clears unread count', async t => {
    const dir = await mkdtemp(join(tmpdir(), 'lingcat-notifications-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const database = new URL('../packages/server-core/core/database/', import.meta.url)
    const chat = new URL('../packages/server-core/modules/chat/', import.meta.url)
    const messaging = new URL('../packages/server-core/modules/messaging/', import.meta.url)
    const notifications = new URL('../packages/server-core/modules/notifications/', import.meta.url)
    const core = new URL('../packages/server-core/core/', import.meta.url)
    const source = `
        import assert from 'node:assert/strict';
        const { runMigrations } = await import(${JSON.stringify(new URL('migrate.ts', database))});
        const { db } = await import(${JSON.stringify(new URL('db.ts', database))});
        const { ChatDataBase, UserChatLinker } = await import(${JSON.stringify(new URL('index.ts', chat))});
        const { MessageDataBase } = await import(${JSON.stringify(new URL('index.ts', messaging))});
        const { NotificationDataBase } = await import(${JSON.stringify(new URL('index.ts', notifications))});
        const { default: OutboxDispatcher } = await import(${JSON.stringify(new URL('events/OutboxDispatcher.ts', core))});
        const { default: Connections } = await import(${JSON.stringify(new URL('realtime/ConnectionRegistry.ts', core))});
        try {
            await runMigrations();
            await db('Users').insert([
                { id: 'u1', username: 'u1', nickname: 'U1', password: 'p', created_at: 1 },
                { id: 'u2', username: 'u2', nickname: 'U2', password: 'p', created_at: 2 },
            ]);
            const chatId = await ChatDataBase.createGroup({ title: 'Notify' });
            await UserChatLinker.linkUserAndChat('u1', chatId);
            await UserChatLinker.linkUserAndChat('u2', chatId);
            await MessageDataBase.addMessage({ chat_id: chatId, sender_user_id: 'u1', text: 'hello offline', time: 100 }, 'u1:notify');

            const connections = new Connections();
            connections.register('u1', 's1', () => {});
            await new OutboxDispatcher(connections).tick();

            const list = await NotificationDataBase.list('u2');
            assert.equal(list.length, 1);
            assert.equal(list[0].body, 'hello offline');
            assert.equal(await NotificationDataBase.unreadCount('u2'), 1);
            assert.equal(await NotificationDataBase.markRead('u2', [], true), 0);
            assert.equal((await NotificationDataBase.list('u2'))[0].read_at != null, true);
        } finally { await MessageDataBase.close(); await db.destroy(); }
    `
    await promisify(execFile)(process.execPath, [...process.execArgv, '--input-type=module', '--eval', source], {
        cwd: dir, timeout: 10000,
    })
})
