import type { Knex } from 'knex'

export async function up(knex: Knex) {
    if (await knex.schema.hasTable('UserChatLinker')) {
        await knex.schema.dropTable('UserChatLinker')
    }
}

export async function down(knex: Knex) {
    if (!await knex.schema.hasTable('UserChatLinker')) {
        await knex.schema.createTable('UserChatLinker', (table) => {
            table.increments('seq').primary()
            table.string('user_id').notNullable()
            table.string('chat_id').notNullable()
            table.boolean('favorited_by_user').notNullable().defaultTo(false)
            table.index('user_id', 'idx_ucl_user_id')
            table.index('chat_id', 'idx_ucl_chat_id')
            table.unique(['user_id', 'chat_id'], 'idx_unique_user_chat')
        })
    }
}
