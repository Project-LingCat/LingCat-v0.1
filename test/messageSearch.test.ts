import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { test } from 'node:test'

const database = new URL('../packages/server-core/core/database/', import.meta.url)
const chat = new URL('../packages/server-core/modules/chat/data/', import.meta.url)
const messaging = new URL('../packages/server-core/modules/messaging/data/', import.meta.url)

test('message search is member-scoped, filterable and escapes wildcards', async t => {
    const dir = await mkdtemp(join(tmpdir(), 'lingcat-search-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const source = `
        import assert from 'node:assert/strict';
        const { runMigrations } = await import(${JSON.stringify(new URL('migrate.ts', database))});
        const { db } = await import(${JSON.stringify(new URL('db.ts', database))});
        const { default: Chat } = await import(${JSON.stringify(new URL('ChatDataBase.ts', chat))});
        const { default: Links } = await import(${JSON.stringify(new URL('UserChatLinker.ts', chat))});
        const { default: Messages } = await import(${JSON.stringify(new URL('MessageDataBase.ts', messaging))});
        try {
            await runMigrations();
            await db('Users').insert([
                { id: 'u1', username: 'u1', nickname: 'U1', password: 'p', created_at: 1 },
                { id: 'u2', username: 'u2', nickname: 'U2', password: 'p', created_at: 2 },
            ]);
            const first = await Chat.createGroup({ title: 'First' });
            const second = await Chat.createGroup({ title: 'Second' });
            const privateChat = await Chat.createOrGetPrivate({ a: 'u2', b: 'u2' });
            await Links.linkUserAndChat('u1', first);
            await Links.linkUserAndChat('u1', second);
            await Links.linkUserAndChat('u2', privateChat);

            await Messages.addMessage({ chat_id: first, sender_user_id: 'u1', text: 'hello world', time: 100 });
            await Messages.addMessage({ chat_id: first, sender_user_id: 'u2', text: '100% done', time: 200 });
            await Messages.addMessage({ chat_id: second, sender_user_id: 'u1', text: 'hello again', time: 300 });
            await Messages.addMessage({ chat_id: privateChat, sender_user_id: 'u2', text: 'hello private', time: 400 });

            if (await db.schema.hasTable('MessageSearch')) {
                const virtual = await db.raw("SELECT name FROM sqlite_master WHERE type='table' AND name='MessageSearch'");
                assert.ok(virtual.length > 0);
            }

            const all = await Messages.search('u1', 'hello', {});
            assert.deepEqual(all.messages.map(m => m.text), ['hello again', 'hello world']);
            assert.equal(all.hasMore, false);

            const scoped = await Messages.search('u1', 'hello', { chat_id: first });
            assert.deepEqual(scoped.messages.map(m => m.text), ['hello world']);

            const wildcard = await Messages.search('u1', '%', {});
            assert.deepEqual(wildcard.messages.map(m => m.text), ['100% done']);

            const page = await Messages.search('u1', 'hello', { limit: 1, offset: 0 });
            assert.equal(page.messages.length, 1);
            assert.equal(page.hasMore, true);
            const next = await Messages.search('u1', 'hello', { limit: 1, offset: 1 });
            assert.equal(next.messages.length, 1);
            assert.notEqual(next.messages[0].chat_id + ':' + next.messages[0].id, page.messages[0].chat_id + ':' + page.messages[0].id);

            await Messages.editText(first, 1, 'changed searchable text');
            const edited = await Messages.search('u1', 'searchable', {});
            assert.deepEqual(edited.messages.map(m => m.text), ['changed searchable text']);
        } finally { await Messages.close(); await db.destroy(); }
    `
    await promisify(execFile)(process.execPath, [...process.execArgv, '--input-type=module', '--eval', source], {
        cwd: dir, timeout: 15000,
    })
})
