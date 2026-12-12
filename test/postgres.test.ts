import assert from 'node:assert/strict'
import { test } from 'node:test'

const databaseUrl = process.env.LINGCAT_TEST_DATABASE_URL
if (databaseUrl) {
    process.env.LINGCAT_DATABASE_CLIENT = 'postgres'
    process.env.LINGCAT_DATABASE_URL = databaseUrl
}

test('PostgreSQL provider runs migrations, CRUD and idempotent message append', {
    skip: !databaseUrl,
}, async () => {
    const database = new URL('../packages/server-core/core/database/', import.meta.url)
    const chat = new URL('../packages/server-core/modules/chat/data/', import.meta.url)
    const messaging = new URL('../packages/server-core/modules/messaging/data/', import.meta.url)
    const users = new URL('../packages/server-core/modules/users/data/', import.meta.url)

    const { runMigrations } = await import(new URL('migrate.ts', database).href)
    const { db } = await import(new URL('db.ts', database).href)
    const { default: Chat } = await import(new URL('ChatDataBase.ts', chat).href)
    const { default: Messages } = await import(new URL('MessageDataBase.ts', messaging).href)
    const { default: Users } = await import(new URL('UserDataBase.ts', users).href)

    try {
        await runMigrations()
        const suffix = Date.now().toString()
        const userId = await Users.createUser({ username: 'pg' + suffix, nickname: 'PG', password: 'pw' })
        const chatId = await Chat.createGroup({ title: 'PostgreSQL' })
        const key = 'pg:' + suffix
        const first = await Messages.addMessageResult({ chat_id: chatId, sender_user_id: userId, text: 'hello', time: Date.now() }, key)
        const retry = await Messages.addMessageResult({ chat_id: chatId, sender_user_id: userId, text: 'hello', time: Date.now() }, key)
        assert.deepEqual(retry, { id: first.id, created: false })

        const list = await Messages.getMessages(chatId, { limit: 10 })
        assert.equal(list.length, 1)
        assert.equal(list[0].text, 'hello')
    } finally {
        await db.destroy()
    }
})
