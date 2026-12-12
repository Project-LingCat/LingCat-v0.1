import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { test } from 'node:test'

const database = new URL('../packages/server-core/core/database/', import.meta.url)
const groups = new URL('../packages/server-core/modules/groups/data/', import.meta.url)
const chat = new URL('../packages/server-core/modules/chat/data/', import.meta.url)

test('join request repository submits, lists and reviews pending requests', async t => {
    const dir = await mkdtemp(join(tmpdir(), 'lingcat-join-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const source = `
        import assert from 'node:assert/strict';
        const { runMigrations } = await import(${JSON.stringify(new URL('migrate.ts', database))});
        const { db } = await import(${JSON.stringify(new URL('db.ts', database))});
        const { default: JoinRequests } = await import(${JSON.stringify(new URL('JoinRequestDataBase.ts', groups))});
        const { default: Chat } = await import(${JSON.stringify(new URL('ChatDataBase.ts', chat))});
        try {
            await runMigrations();
            await db('Users').insert([
                { id: 'u1', username: 'u1', nickname: 'U1', password: 'p', created_at: 1 },
                { id: 'u2', username: 'u2', nickname: 'U2', password: 'p', created_at: 2 },
            ]);
            const chatId = await Chat.createGroup({ title: 'Join Test' });
            const first = await JoinRequests.submit(chatId, 'u2', 'please');
            const again = await JoinRequests.submit(chatId, 'u2', 'changed');
            assert.equal(again.id, first.id);
            assert.equal(again.answer, 'please');
            assert.equal((await JoinRequests.listPending(chatId)).length, 1);

            await JoinRequests.review(first.id, 'rejected', 'u1');
            assert.equal((await JoinRequests.listPending(chatId)).length, 0);
            const reapplied = await JoinRequests.submit(chatId, 'u2', 'second chance');
            assert.equal(reapplied.id, first.id);
            assert.equal(reapplied.answer, 'second chance');
            assert.equal(reapplied.status, 'pending');
            assert.equal((await JoinRequests.listPending(chatId)).length, 1);
        } finally { await db.destroy(); }
    `
    await promisify(execFile)(process.execPath, [...process.execArgv, '--input-type=module', '--eval', source], {
        cwd: dir, timeout: 15000,
    })
})
