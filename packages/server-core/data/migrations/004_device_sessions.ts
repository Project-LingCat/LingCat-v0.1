import type { Knex } from 'knex'

export async function up(knex: Knex) {
    if (!await knex.schema.hasTable('Devices')) {
        await knex.schema.createTable('Devices', (table) => {
            table.string('id').primary()
            table.string('user_id').notNullable().references('id').inTable('Users').onDelete('CASCADE')
            table.string('name')
            table.bigInteger('created_at').notNullable()
            table.bigInteger('last_seen_at').notNullable()

            table.index('user_id', 'idx_devices_user')
        })
    }

    if (!await knex.schema.hasTable('DeviceSessions')) {
        await knex.schema.createTable('DeviceSessions', (table) => {
            table.string('id').primary()
            table.string('user_id').notNullable().references('id').inTable('Users').onDelete('CASCADE')
            table.string('device_id').references('id').inTable('Devices').onDelete('SET NULL')
            table.bigInteger('created_at').notNullable()
            table.bigInteger('last_seen_at').notNullable()
            table.bigInteger('expires_at').notNullable()
            table.bigInteger('revoked_at')

            table.index('user_id', 'idx_device_sessions_user')
            table.index('device_id', 'idx_device_sessions_device')
        })
    }

    if (!await knex.schema.hasTable('RefreshTokens')) {
        await knex.schema.createTable('RefreshTokens', (table) => {
            table.string('id').primary()
            table.string('session_id').notNullable().references('id').inTable('DeviceSessions').onDelete('CASCADE')
            table.string('user_id').notNullable().references('id').inTable('Users').onDelete('CASCADE')
            table.string('device_id').references('id').inTable('Devices').onDelete('SET NULL')
            table.string('token_hash').notNullable().unique()
            table.bigInteger('created_at').notNullable()
            table.bigInteger('expires_at').notNullable()
            table.bigInteger('revoked_at')
            table.string('replaced_by')

            table.index('session_id', 'idx_refresh_tokens_session')
            table.index('user_id', 'idx_refresh_tokens_user')
        })
    }
}

export async function down(knex: Knex) {
    for (const table of ['RefreshTokens', 'DeviceSessions', 'Devices']) {
        if (await knex.schema.hasTable(table)) await knex.schema.dropTable(table)
    }
}
