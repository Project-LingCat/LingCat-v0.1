import type { Knex } from 'knex'

export async function up(knex: Knex) {
    if (!await knex.schema.hasColumn('Messages', 'request_key')) {
        await knex.schema.alterTable('Messages', (table) => {
            table.text('request_key')
        })
    }

    if (!await knex.schema.hasTable('Messages')) return
    const requestIndex = await knex('sqlite_master').where({ type: 'index', name: 'idx_messages_request_key' }).first()
    if (!requestIndex) {
        await knex.schema.alterTable('Messages', (table) => {
            table.unique(['chat_id', 'request_key'], 'idx_messages_request_key')
        })
    }
}

export async function down(knex: Knex) {
    if (!await knex.schema.hasTable('Messages')) return
    const requestIndex = await knex('sqlite_master').where({ type: 'index', name: 'idx_messages_request_key' }).first()
    if (requestIndex) {
        await knex.schema.alterTable('Messages', (table) => {
            table.dropUnique(['chat_id', 'request_key'], 'idx_messages_request_key')
        })
    }
    if (await knex.schema.hasColumn('Messages', 'request_key')) {
        await knex.schema.alterTable('Messages', (table) => {
            table.dropColumn('request_key')
        })
    }
}
