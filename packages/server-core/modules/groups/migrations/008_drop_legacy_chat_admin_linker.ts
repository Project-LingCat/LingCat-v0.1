import type { Knex } from 'knex'

export async function up(knex: Knex) {
    if (await knex.schema.hasTable('ChatAdminLinker')) {
        await knex.schema.dropTable('ChatAdminLinker')
    }
}

export async function down(knex: Knex) {
    if (!await knex.schema.hasTable('ChatAdminLinker')) {
        await knex.schema.createTable('ChatAdminLinker', (table) => {
            table.increments('key_id').primary()
            table.string('chat_id').notNullable().references('id').inTable('Chats').onDelete('CASCADE')
            table.string('user_id').notNullable().references('id').inTable('Users').onDelete('CASCADE')
            table.string('role').defaultTo('admin')
            table.json('permissions').defaultTo('{}')
            table.unique(['chat_id', 'user_id'], 'idx_unique_chat_admin')
            table.index('chat_id', 'idx_chat_admins_chat')
        })
    }
}
