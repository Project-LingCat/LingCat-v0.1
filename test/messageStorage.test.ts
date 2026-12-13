import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const database = new URL('../packages/server-core/core/database/', import.meta.url)
const chat = new URL('../packages/server-core/modules/chat/data/', import.meta.url)
const groups = new URL('../packages/server-core/modules/groups/data/', import.meta.url)
const messaging = new URL('../packages/server-core/modules/messaging/data/', import.meta.url)
const core = new URL('../packages/server-core/core/', import.meta.url)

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
            assert.deepEqual(applied, ['001_baseline.ts', '002_chat_members.ts', '003_message_request_key.ts', '004_device_sessions.ts', '005_client_message_id.ts', '006_chat_summaries.ts', '007_drop_legacy_user_chat_linker.ts', '008_drop_legacy_chat_admin_linker.ts', '009_notifications.ts', '010_message_recalled.ts', '011_chat_join_requests.ts', '012_message_search.ts']);
            assert.equal(await db.schema.hasTable('ChatMembers'), true);
            assert.equal(await db.schema.hasColumn('Meetings', 'last_active_at'), true);
            assert.equal(await db.schema.hasColumn('Messages', 'request_key'), true);
            assert.equal(await db.schema.hasColumn('Messages', 'client_message_id'), true);
            assert.equal(await db.schema.hasColumn('Messages', 'recalled_at'), true);
            assert.equal(await db.schema.hasTable('DeviceSessions'), true);
            assert.equal(await db.schema.hasTable('RefreshTokens'), true);
            assert.equal(await db.schema.hasTable('ChatSummaries'), true);
            assert.equal(await db.schema.hasTable('OutboxEvents'), true);
            assert.equal(await db.schema.hasTable('UserChatLinker'), false);
            assert.equal(await db.schema.hasTable('ChatAdminLinker'), false);
            assert.equal(await db.schema.hasTable('Notifications'), true);
            assert.equal(await db.schema.hasTable('ChatJoinRequests'), true);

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

test('chat and group repositories write the new tables', async t => {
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
            assert.equal(await Admins.isOwner(group, 'u1'), true);
            assert.equal(await Admins.isAdmin(group, 'u2'), true);
            assert.equal(await Admins.checkAdminPermission(group, 'u2', 'kick'), true);
            assert.deepEqual(
                (await Admins.queryAdminsOfChat(group)).map(a => [a.id, a.role]).sort(),
                [['u1', 'owner'], ['u2', 'admin']],
            );

            await Links.setUserChatFavourited('u2', group, true);
            assert.equal((await db('ChatMembers').where({ chat_id: group, user_id: 'u2' }).first()).favorited_by_user, 1);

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
            assert.equal(listed.unread_count, 3);
            await Links.setLastRead('u1', chat, a.id);
            assert.equal((await Links.queryChatsOfUser('u1', { limit: 10 }))[0].unread_count, 0);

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
