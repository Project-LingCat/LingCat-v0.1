import type { Knex } from 'knex'

export async function up(knex: Knex) {
    if (!await knex.schema.hasTable('Notifications')) {
        await knex.schema.createTable('Notifications', (table) => {
            table.string('id').primary()
            table.string('user_id').notNullable().references('id').inTable('Users').onDelete('CASCADE')
            table.string('type').notNullable()
            table.string('title')
            table.text('body')
            table.string('chat_id')
            table.integer('message_id')
            table.bigInteger('created_at').notNullable()
            table.bigInteger('read_at')

            table.index('user_id', 'idx_notifications_user')
            table.index(['user_id', 'created_at'], 'idx_notifications_user_time')
            table.unique(['user_id', 'type', 'chat_id', 'message_id'], 'idx_unique_notification')
        })
    }
}

export async function down(knex: Knex) {
    if (await knex.schema.hasTable('Notifications')) {
        await knex.schema.dropTable('Notifications')
    }
}
