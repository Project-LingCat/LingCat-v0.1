import type { Knex } from 'knex'

export async function up(knex: Knex) {
    if (await knex.schema.hasTable('ChatJoinRequests')) return
    await knex.schema.createTable('ChatJoinRequests', (table) => {
        table.string('id').primary()
        table.string('chat_id').notNullable().references('id').inTable('Chats').onDelete('CASCADE')
        table.string('user_id').notNullable().references('id').inTable('Users').onDelete('CASCADE')
        table.text('answer')
        table.string('status').notNullable().defaultTo('pending')
        table.bigInteger('created_at').notNullable()
        table.bigInteger('reviewed_at')
        table.string('reviewed_by')
        table.unique(['chat_id', 'user_id'])
        table.index(['chat_id', 'status'])
    })
}

export async function down(knex: Knex) {
    if (await knex.schema.hasTable('ChatJoinRequests')) await knex.schema.dropTable('ChatJoinRequests')
}
