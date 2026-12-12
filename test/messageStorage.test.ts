import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { JournalMessageStore } from 'lingcat-storage-engine'
import { HttpMessageStore, MESSAGE_RPC_PREFIX as prefix } from 'lingcat-server-storage-api'
import { createMessageRpcApp } from '../apps/storage-server/messageRpc.ts'
import { loadStorageConfig } from '../apps/storage-server/config.ts'

const database = new URL('../packages/server-core/core/database/', import.meta.url)
const chat = new URL('../packages/server-core/modules/chat/data/', import.meta.url)
const groups = new URL('../packages/server-core/modules/groups/data/', import.meta.url)
const messaging = new URL('../packages/server-core/modules/messaging/data/', import.meta.url)
const core = new URL('../packages/server-core/core/', import.meta.url)

const token = 'test-only-storage-token-at-least-32-chars'
const message = { chat_id: 'chat', text: 'hello', time: 1_700_000_000_000 }

async function directory() {
    return mkdtemp(join(tmpdir(), 'lingcat-messages-'))
}

test('database migrations create the baseline and backfill legacy chat data', async t => {
    const dir = await directory()
    t.after(() => rm(dir, { recursive: true, force: true }))
    const source = `
        import assert from 'node:assert/strict';
        const { db } = await import(${JSON.stringify(new URL('db.ts', database))});
        const { runMigrations } = await import(${JSON.stringify(new URL('migrate.ts', database))});
        try {
            await db.schema.createTable('Users', t => {
                t.increments('key_id').primary();
                t.string('id').unique().notNullable();
                t.string('username').unique();
                t.string('nickname').notNullable();
                t.string('password').notNullable();
                t.integer('created_at').notNullable();
            });
            await db('Users').insert([
                { id: 'u1', username: 'u1', nickname: 'U1', password: 'p', created_at: 1 },
                { id: 'u2', username: 'u2', nickname: 'U2', password: 'p', created_at: 2 },
                { id: 'u3', username: 'u3', nickname: 'U3', password: 'p', created_at: 3 },
            ]);
            await db.schema.createTable('Chats', t => {
                t.string('id').primary();
                t.string('type').notNullable();
                t.string('title');
                t.integer('created_at').notNullable();
            });
            await db('Chats').insert([
                { id: 'u1_u2', type: 'private', title: null, created_at: 10 },
                { id: 'g1', type: 'group', title: 'Group One', created_at: 20 },
            ]);
            await db.schema.createTable('UserChatLinker', t => {
                t.string('user_id').notNullable();
                t.string('chat_id').notNullable();
                t.boolean('favorited_by_user').notNullable().defaultTo(false);
            });
            await db('UserChatLinker').insert([
                { user_id: 'u1', chat_id: 'u1_u2', favorited_by_user: true },
                { user_id: 'u2', chat_id: 'u1_u2', favorited_by_user: false },
                { user_id: 'u1', chat_id: 'g1', favorited_by_user: false },
                { user_id: 'u2', chat_id: 'g1', favorited_by_user: false },
                { user_id: 'u3', chat_id: 'g1', favorited_by_user: true },
            ]);
            await db.schema.createTable('ChatAdminLinker', t => {
                t.string('chat_id').notNullable();
                t.string('user_id').notNullable();
                t.string('role').notNullable();
                t.string('permissions').notNullable();
            });
            await db('ChatAdminLinker').insert([
                { chat_id: 'g1', user_id: 'u1', role: 'owner', permissions: '{}' },
                { chat_id: 'g1', user_id: 'u2', role: 'admin', permissions: '{\"kick\":true}' },
            ]);
            await db.schema.createTable('Meetings', t => {
                t.string('id').primary();
                t.string('chat_id');
                t.string('room');
                t.string('starter_user_id');
                t.integer('created_at');
            });

            const [, applied] = await runMigrations();
            assert.deepEqual(applied, ['001_baseline.ts', '002_chat_members.ts', '003_message_request_key.ts', '004_device_sessions.ts', '005_client_message_id.ts', '006_chat_summaries.ts']);
            assert.equal(await db.schema.hasTable('ChatMembers'), true);
            assert.equal(await db.schema.hasColumn('Meetings', 'last_active_at'), true);
            assert.equal(await db.schema.hasColumn('Messages', 'request_key'), true);
            assert.equal(await db.schema.hasColumn('Messages', 'client_message_id'), true);
            assert.equal(await db.schema.hasTable('DeviceSessions'), true);
            assert.equal(await db.schema.hasTable('RefreshTokens'), true);
            assert.equal(await db.schema.hasTable('ChatSummaries'), true);
            assert.equal(await db.schema.hasTable('OutboxEvents'), true);

            const members = await db('ChatMembers').orderBy(['chat_id', 'user_id']);
            assert.equal(members.length, 5);
            assert.deepEqual(
                members.filter(m => m.chat_id === 'u1_u2').map(m => [m.user_id, m.favorited_by_user, m.joined_at]),
                [['u1', 1, 10], ['u2', 0, 10]],
            );
            assert.equal(members.find(m => m.chat_id === 'g1' && m.user_id === 'u3').favorited_by_user, 1);

            assert.deepEqual(await db('DirectChats').select('chat_id', 'user_a_id', 'user_b_id'), [
                { chat_id: 'u1_u2', user_a_id: 'u1', user_b_id: 'u2' },
            ]);
            assert.deepEqual(await db('Groups').select('id', 'chat_id', 'name', 'owner_id'), [
                { id: 'g1', chat_id: 'g1', name: 'Group One', owner_id: 'u1' },
            ]);
            assert.deepEqual(
                (await db('GroupMembers').where('group_id', 'g1').orderBy('user_id').select('user_id', 'role', 'permissions')).map(m => [m.user_id, m.role, m.permissions]),
                [['u1', 'owner', '{}'], ['u2', 'admin', '{\"kick\":true}'], ['u3', 'member', '{}']],
            );

            const [, again] = await runMigrations();
            assert.deepEqual(again, []);
        } finally { await db.destroy(); }
    `
    await promisify(execFile)(process.execPath, [...process.execArgv, '--input-type=module', '--eval', source], {
        cwd: dir, timeout: 10000,
    })
})

test('chat and group repositories dual-write the new tables', async t => {
    const dir = await directory()
    t.after(() => rm(dir, { recursive: true, force: true }))
    const source = `
        import assert from 'node:assert/strict';
        const { runMigrations } = await import(${JSON.stringify(new URL('migrate.ts', database))});
        const { default: Chat } = await import(${JSON.stringify(new URL('ChatDataBase.ts', chat))});
        const { default: Links } = await import(${JSON.stringify(new URL('UserChatLinker.ts', chat))});
        const { default: Admins } = await import(${JSON.stringify(new URL('ChatAdminLinker.ts', groups))});
        const { default: Groups } = await import(${JSON.stringify(new URL('GroupDataBase.ts', groups))});
        const { db } = await import(${JSON.stringify(new URL('db.ts', database))});
        try {
            await runMigrations();
            await db('Users').insert([
                { id: 'u1', username: 'u1', nickname: 'U1', password: 'p', created_at: 1 },
                { id: 'u2', username: 'u2', nickname: 'U2', password: 'p', created_at: 2 },
            ]);

            const group = await Chat.createGroup({ title: 'Group' });
            await Groups.create({ id: group, chat_id: group, name: 'Group', owner_id: 'u1' });
            await Links.linkUserAndChat('u1', group);
            await Links.linkUserAndChat('u2', group);
            await Admins.addAdmin(group, 'u1', 'owner');
            await Admins.addAdmin(group, 'u2', 'admin');
            await Admins.updateAdminPermissions(group, 'u2', '{\"kick\":true}');

            assert.deepEqual(
                (await db('GroupMembers').where('group_id', group).orderBy('user_id').select('user_id', 'role')).map(m => [m.user_id, m.role]),
                [['u1', 'owner'], ['u2', 'admin']],
            );
            assert.equal((await db('ChatAdminLinker').where('chat_id', group).count('* as n').first()).n, 2);
            assert.equal(await Admins.isOwner(group, 'u1'), true);
            assert.equal(await Admins.isAdmin(group, 'u2'), true);
            assert.equal(await Admins.checkAdminPermission(group, 'u2', 'kick'), true);
            assert.deepEqual(
                (await Admins.queryAdminsOfChat(group)).map(a => [a.id, a.role]).sort(),
                [['u1', 'owner'], ['u2', 'admin']],
            );

            await Links.setUserChatFavourited('u2', group, true);
            assert.equal((await db('ChatMembers').where({ chat_id: group, user_id: 'u2' }).first()).favorited_by_user, 1);
            assert.equal((await db('UserChatLinker').where({ chat_id: group, user_id: 'u2' }).first()).favorited_by_user, 1);

            const direct = await Chat.createOrGetPrivate({ a: 'u2', b: 'u1' });
            assert.deepEqual(await db('DirectChats').where('chat_id', direct).first('user_a_id', 'user_b_id'), {
                user_a_id: 'u1', user_b_id: 'u2',
            });
            await Links.linkUserAndChat('u1', direct);
            await Links.linkUserAndChat('u2', direct);
            assert.equal(await Links.getAnotherUserInPrivateChat(direct, 'u1'), 'u2');

            await Links.unlinkUserAndChat('u2', group);
            await Admins.removeAdmin(group, 'u2');
            assert.equal(await db('ChatMembers').where({ chat_id: group, user_id: 'u2' }).first(), undefined);
            assert.equal(await db('GroupMembers').where({ group_id: group, user_id: 'u2' }).first(), undefined);
            assert.equal(await db('UserChatLinker').where({ chat_id: group, user_id: 'u2' }).first(), undefined);
            assert.equal(await db('ChatAdminLinker').where({ chat_id: group, user_id: 'u2' }).first(), undefined);
        } finally { await db.destroy(); }
    `
    await promisify(execFile)(process.execPath, [...process.execArgv, '--input-type=module', '--eval', source], {
        cwd: dir, timeout: 10000,
    })
})

test('SQLite message append is idempotent and commits the chat summary with the message', async t => {
    const dir = await directory()
    t.after(() => rm(dir, { recursive: true, force: true }))
    const source = `
        import assert from 'node:assert/strict';
        const { runMigrations } = await import(${JSON.stringify(new URL('migrate.ts', database))});
        const { default: Chat } = await import(${JSON.stringify(new URL('ChatDataBase.ts', chat))});
        const { default: Messages } = await import(${JSON.stringify(new URL('MessageDataBase.ts', messaging))});
        const { default: Links } = await import(${JSON.stringify(new URL('UserChatLinker.ts', chat))});
        const { default: OutboxDispatcher } = await import(${JSON.stringify(new URL('events/OutboxDispatcher.ts', core))});
        const { default: Connections } = await import(${JSON.stringify(new URL('realtime/ConnectionRegistry.ts', core))});
        const { Methods } = await import(${JSON.stringify(new URL('../packages/protocol/main.ts', import.meta.url))});
        const { db } = await import(${JSON.stringify(new URL('db.ts', database))});
        try {
            await runMigrations();
            const chat = await Chat.createGroup({ title: 'G' });
            const first = await Messages.addMessageResult({ chat_id: chat, sender_user_id: 'u1', text: 'hi', time: 100 }, 'u1:request');
            const retry = await Messages.addMessageResult({ chat_id: chat, sender_user_id: 'u1', text: 'hi', time: 999 }, 'u1:request');
            assert.deepEqual(first, { id: 1, created: true });
            assert.deepEqual(retry, { id: 1, created: false });
            await assert.rejects(
                Messages.addMessageResult({ chat_id: chat, sender_user_id: 'u1', text: 'different', time: 100 }, 'u1:request'),
                (e) => e.code === 400 && /different message/.test(e.message),
            );
            const second = await Messages.addMessageResult({ chat_id: chat, sender_user_id: 'u2', text: 'yo', time: 200 }, 'u2:request');
            assert.deepEqual(second, { id: 2, created: true });
            const summary = await db('Chats').where({ id: chat }).first();
            assert.equal(summary.last_message_id, 2);
            assert.equal(summary.last_message_time, 200);
            const [a, b] = await Promise.all([
                Messages.addMessageResult({ chat_id: chat, sender_user_id: 'u3', text: 'race', time: 300 }, 'u3:race'),
                Messages.addMessageResult({ chat_id: chat, sender_user_id: 'u3', text: 'race', time: 301 }, 'u3:race'),
            ]);
            assert.equal(a.id, b.id);
            assert.equal([a, b].filter((r) => r.created).length, 1);
            assert.equal((await db('Messages').where({ chat_id: chat }).count('* as n').first()).n, 3);

            await Links.linkUserAndChat('u1', chat);
            const [listed] = await Links.queryChatsOfUser('u1', { limit: 10 });
            assert.equal(listed.id, chat);
            assert.equal(listed.last_message_id, a.id);
            assert.equal(listed.last_message_text, 'race');

            const readSummary = await db('ChatSummaries').where({ chat_id: chat }).first();
            assert.equal(readSummary.last_message_id, a.id);
            assert.equal(readSummary.last_message_text, 'race');

            const connections = new Connections();
            const received = [];
            connections.register('u1', 's1', (p) => received.push(p.method_id));
            await new OutboxDispatcher(connections).tick();
            assert.ok(received.includes(Methods.Update_My_Chats_Event));
            assert.equal((await db('OutboxEvents').whereNull('processed_at').count('* as n').first()).n, 0);
        } finally { await Messages.close(); await db.destroy(); }
    `
    await promisify(execFile)(process.execPath, [...process.execArgv, '--input-type=module', '--eval', source], {
        cwd: dir, timeout: 10000,
    })
})

test('standalone storage configuration resolves paths and gives environment overrides priority', async t => {
    const dir = await directory()
    t.after(() => rm(dir, { recursive: true, force: true }))
    assert.deepEqual(loadStorageConfig({ LINGCAT_STORAGE_TOKEN: token }, dir), {
        hostname: '127.0.0.1', port: 3602, data_dir: join(dir, 'lingcat_storage'), token,
    })
    await writeFile(join(dir, 'custom.json'), JSON.stringify({ hostname: '::1', port: 3702, data_dir: 'state', token }))
    const env = { LINGCAT_STORAGE_CONFIG: 'custom.json', LINGCAT_STORAGE_PORT: '4702' }
    assert.deepEqual(loadStorageConfig(env, dir), { hostname: '::1', port: 4702, data_dir: join(dir, 'state'), token })
    assert.throws(() => loadStorageConfig({ ...env, LINGCAT_STORAGE_PORT: '0' }, dir), /port/)
    assert.throws(() => loadStorageConfig({ LINGCAT_STORAGE_CONFIG: 'missing.json' }, dir), { code: 'ENOENT' })
})

async function listen(t: TestContext, server: ReturnType<typeof createServer>) {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    t.after(() => new Promise<void>(resolve => {
        server.close(() => resolve())
        server.closeAllConnections()
    }))
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

for (const mode of ['embedded', 'remote']) {
    test(`${mode}: concurrent append, per-chat IDs, idempotency, paging and latest summary`, async t => {
        const dir = await directory()
        const engine = await JournalMessageStore.open(dir)
        t.after(async () => { await engine.close(); await rm(dir, { recursive: true, force: true }) })
        const store = mode === 'embedded' ? engine : new HttpMessageStore(
            await listen(t, createServer(createMessageRpcApp(engine, token))), token)
        const ids = await Promise.all(Array.from({ length: 12 }, (_, i) => store.append(`request-${i}`, message)))
        assert.deepEqual([...ids].sort((a, b) => a - b), Array.from({ length: 12 }, (_, i) => i + 1))
        assert.equal(await store.append('request-0', message), ids[0])
        assert.deepEqual(await store.appendResult('request-0', { ...message, time: message.time + 1 }), { id: ids[0], created: false })
        await assert.rejects(async () => store.append('request-0', { ...message, text: 'different' }))
        assert.equal(await store.append('request-0', { ...message, chat_id: 'other' }), 1)
        assert.deepEqual((await store.list('chat', { before: 8, limit: 2 })).map(m => m.id), [6, 7])
        assert.deepEqual((await store.list('chat', { after: 10 })).map(m => m.id), [11, 12])
        await store.edit('chat', 12, 'edited')
        const [latest] = await store.latest(['missing', 'chat'])
        assert.equal(latest.id, 12)
        assert.equal(latest.time, message.time)
        assert.equal(latest.text, 'edited')
    })
}

test('replay preserves edits and request IDs, discards an interrupted tail and excludes a second writer', async t => {
    const dir = await directory()
    const engine = await JournalMessageStore.open(dir)
    try {
        await assert.rejects(JournalMessageStore.open(dir), { code: 'EEXIST' })
        await engine.append('first', message)
        await engine.edit('chat', 1, 'edited')
    } finally {
        await engine.close()
    }
    await appendFile(join(dir, 'messages-v1.log'), '{"op":"append"')
    const reopened = await JournalMessageStore.open(dir)
    t.after(async () => { await reopened.close(); await rm(dir, { recursive: true, force: true }) })
    assert.equal((await reopened.list('chat', {}))[0].text, 'edited')
    assert.equal(await reopened.append('first', message), 1)
    assert.equal(await reopened.append('second', message), 2)
})

test('RPC retry after commit with a lost response writes only one message', async t => {
    const dir = await directory()
    const engine = await JournalMessageStore.open(dir)
    t.after(async () => { await engine.close(); await rm(dir, { recursive: true, force: true }) })
    let dropped = false
    const app = createMessageRpcApp(engine, token)
    const origin = await listen(t, createServer((req, res) => {
        if (req.url === `${prefix}/append` && req.headers.authorization && !dropped) {
            dropped = true
            const end = res.end.bind(res)
            res.end = ((...args: unknown[]) => {
                if (res.statusCode === 200) return res.destroy()
                return Reflect.apply(end, res, args)
            }) as typeof res.end
        }
        app(req, res)
    }))
    assert.equal((await fetch(`${origin}${prefix}/append`, { method: 'POST' })).status, 401)
    const client = new HttpMessageStore(origin, token)
    assert.equal(await client.append('lost-reply', message), 1)
    assert.equal(dropped, true)
    assert.equal((await client.list('chat', {})).length, 1)
})

for (const mode of ['embedded', 'remote'] as const) test(`${mode}: SQLite chat list sorts and paginates using journal summaries`, async t => {
    const dir = await directory()
    t.after(() => rm(dir, { recursive: true, force: true }))
    await mkdir(join(dir, 'lingcat_data'))
    let url: string | undefined
    if (mode === 'remote') {
        const storageDir = await directory()
        const engine = await JournalMessageStore.open(storageDir)
        t.after(async () => { await engine.close(); await rm(storageDir, { recursive: true, force: true }) })
        url = await listen(t, createServer(createMessageRpcApp(engine, token)))
    }
    await writeFile(join(dir, 'lingcat_data', 'config.json'), JSON.stringify({ message_storage: { mode, url } }))
    const source = `
        import assert from 'node:assert/strict';
        const { runMigrations } = await import(${JSON.stringify(new URL('migrate.ts', database))});
        await runMigrations();
        const { default: Chat } = await import(${JSON.stringify(new URL('ChatDataBase.ts', chat))});
        const { default: Links } = await import(${JSON.stringify(new URL('UserChatLinker.ts', chat))});
        const { default: Messages } = await import(${JSON.stringify(new URL('MessageDataBase.ts', messaging))});
        const { db } = await import(${JSON.stringify(new URL('db.ts', database))});
        try {
            const first = await Chat.createGroup({ title: 'First' });
            const second = await Chat.createGroup({ title: 'Second' });
            await Links.linkUserAndChat('user', first);
            await Links.linkUserAndChat('user', second);
            await Messages.addMessage({ chat_id: first, text: 'hello', time: 100 });
            await Messages.addMessage({ chat_id: second, text: 'secret', time: 200, entities: [{ type: 'spoiler', offset: 0, length: 6 }] });
            const [top] = await Links.queryChatsOfUser('user', { limit: 1 });
            assert.equal(top.id, second);
            assert.equal(top.last_message_id, 1);
            assert.equal(top.last_message_time, 200);
            assert.equal(top.last_message_text, '▒▒▒▒▒▒');
            assert.equal((await Links.queryChatsOfUser('user', { limit: 1, offset: 1 }))[0].id, first);
            assert.equal((await Messages.getMessages(second, { before: null, after: null }))[0].text, 'secret');
        } finally { await Messages.close(); await db.destroy(); }
    `
    await promisify(execFile)(process.execPath, [...process.execArgv, '--input-type=module', '--eval', source], {
        cwd: dir, timeout: 10000, env: { ...process.env, LINGCAT_STORAGE_TOKEN: token },
    })
})
