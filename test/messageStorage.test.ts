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

const token = 'test-only-storage-token-at-least-32-chars'
const message = { chat_id: 'chat', text: 'hello', time: 1_700_000_000_000 }

async function directory() {
    return mkdtemp(join(tmpdir(), 'lingcat-messages-'))
}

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
    const modules = new URL('../packages/server-core/data/', import.meta.url)
    const source = `
        import assert from 'node:assert/strict';
        const { default: Chat } = await import(${JSON.stringify(new URL('ChatDataBase.ts', modules))});
        const { default: Links } = await import(${JSON.stringify(new URL('UserChatLinker.ts', modules))});
        const { default: Messages } = await import(${JSON.stringify(new URL('MessageDataBase.ts', modules))});
        const { db } = await import(${JSON.stringify(new URL('db.ts', modules))});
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
