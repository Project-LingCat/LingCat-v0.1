import type { Knex } from 'knex'

export async function up(knex: Knex) {
    if (!await knex.schema.hasColumn('Messages', 'recalled_at')) {
        await knex.schema.alterTable('Messages', (table) => {
            table.bigInteger('recalled_at')
        })
    }
}

export async function down(knex: Knex) {
    if (await knex.schema.hasColumn('Messages', 'recalled_at')) {
        await knex.schema.alterTable('Messages', (table) => {
            table.dropColumn('recalled_at')
        })
    }
}
