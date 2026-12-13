import type { Knex } from 'knex'
import { databaseClient } from '../../../core/database/db.ts'

export async function up(knex: Knex) {
    if (databaseClient !== 'sqlite') return

    await knex.raw(`CREATE VIRTUAL TABLE IF NOT EXISTS MessageSearch USING fts5(
        chat_id UNINDEXED,
        message_id UNINDEXED,
        text,
        tokenize='trigram'
    )`)

    await knex.raw(`INSERT INTO MessageSearch(rowid, chat_id, message_id, text)
        SELECT key_id, chat_id, id, text FROM Messages
        WHERE key_id NOT IN (SELECT rowid FROM MessageSearch)`)

    await knex.raw(`CREATE TRIGGER IF NOT EXISTS messages_search_insert AFTER INSERT ON Messages BEGIN
        INSERT INTO MessageSearch(rowid, chat_id, message_id, text)
        VALUES (new.key_id, new.chat_id, new.id, new.text);
    END`)
    await knex.raw(`CREATE TRIGGER IF NOT EXISTS messages_search_update AFTER UPDATE OF text ON Messages BEGIN
        DELETE FROM MessageSearch WHERE rowid = old.key_id;
        INSERT INTO MessageSearch(rowid, chat_id, message_id, text)
        VALUES (new.key_id, new.chat_id, new.id, new.text);
    END`)
    await knex.raw(`CREATE TRIGGER IF NOT EXISTS messages_search_delete AFTER DELETE ON Messages BEGIN
        DELETE FROM MessageSearch WHERE rowid = old.key_id;
    END`)
}

export async function down(knex: Knex) {
    if (databaseClient !== 'sqlite') return
    await knex.raw('DROP TRIGGER IF EXISTS messages_search_delete')
    await knex.raw('DROP TRIGGER IF EXISTS messages_search_update')
    await knex.raw('DROP TRIGGER IF EXISTS messages_search_insert')
    await knex.raw('DROP TABLE IF EXISTS MessageSearch')
}
