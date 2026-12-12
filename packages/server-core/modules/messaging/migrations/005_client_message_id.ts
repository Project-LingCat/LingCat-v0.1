import type { Knex } from 'knex'

export async function up(knex: Knex) {
    if (!await knex.schema.hasColumn('Messages', 'client_message_id')) {
        await knex.schema.alterTable('Messages', (table) => {
            table.text('client_message_id')
        })
    }
}

export async function down(knex: Knex) {
    if (await knex.schema.hasColumn('Messages', 'client_message_id')) {
        await knex.schema.alterTable('Messages', (table) => {
            table.dropColumn('client_message_id')
        })
    }
}
