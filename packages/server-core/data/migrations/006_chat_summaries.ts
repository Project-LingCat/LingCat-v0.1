import type { Knex } from 'knex'

export async function up(knex: Knex) {
    if (!await knex.schema.hasTable('ChatSummaries')) {
        await knex.schema.createTable('ChatSummaries', (table) => {
            table.string('chat_id').primary().references('id').inTable('Chats').onDelete('CASCADE')
            table.integer('last_message_id').notNullable().defaultTo(0)
            table.bigInteger('last_message_time').notNullable().defaultTo(0)
            table.text('last_message_text').notNullable().defaultTo('')
            table.text('last_message_entities').notNullable().defaultTo('[]')
            table.string('last_message_sender_user_id')
            table.string('last_message_client_message_id')
            table.bigInteger('updated_at').notNullable().defaultTo(0)
        })
    }

    if (!await knex.schema.hasTable('OutboxEvents')) {
        await knex.schema.createTable('OutboxEvents', (table) => {
            table.increments('id').primary()
            table.string('event_key').notNullable().unique()
            table.string('type').notNullable()
            table.text('payload').notNullable()
            table.bigInteger('created_at').notNullable()
            table.bigInteger('processed_at')
            table.integer('attempts').notNullable().defaultTo(0)
            table.text('last_error')

            table.index(['processed_at', 'id'], 'idx_outbox_pending')
        })
    }

    const latest = await knex('Messages')
        .select('chat_id')
        .max('id as last_message_id')
        .groupBy('chat_id')

    for (const row of latest) {
        const message = await knex('Messages').where({ chat_id: row.chat_id, id: row.last_message_id }).first()
        if (!message) continue
        await knex('ChatSummaries')
            .insert({
                chat_id: row.chat_id,
                last_message_id: message.id,
                last_message_time: message.time,
                last_message_text: message.text,
                last_message_entities: message.entities ?? '[]',
                last_message_sender_user_id: message.sender_user_id ?? null,
                last_message_client_message_id: message.client_message_id ?? null,
                updated_at: Date.now(),
            })
            .onConflict('chat_id')
            .ignore()
    }
}

export async function down(knex: Knex) {
    for (const table of ['OutboxEvents', 'ChatSummaries']) {
        if (await knex.schema.hasTable(table)) await knex.schema.dropTable(table)
    }
}
