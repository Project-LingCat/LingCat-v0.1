import type { Knex } from 'knex'

type TableBuilder = (table: Knex.CreateTableBuilder) => void

const tables: Array<[string, TableBuilder]> = [
    ['Users', (table) => {
        table.increments('key_id').primary()
        table.string('id').unique().notNullable()
        table.string('username').unique()
        table.string('nickname').notNullable()
        table.string('password').notNullable()
        table.string('description')
        table.string('avatar_file_hash')
        table.bigInteger('created_at').notNullable()
    }],
    ['Chats', (table) => {
        table.increments('key_id').primary()
        table.string('id').unique().notNullable()
        table.string('chat_unique').unique()
        table.string('title')
        table.string('description')
        table.string('avatar_file_hash')
        table.string('type').notNullable()
        table.string('settings').defaultTo('{}').notNullable()
        table.bigInteger('created_at').notNullable()
        table.integer('last_message_id').defaultTo(0).notNullable()
        table.bigInteger('last_message_time').defaultTo(0).notNullable()
        table.index('last_message_time', 'idx_chats_last_msg_time')
    }],
    ['UserChatLinker', (table) => {
        table.increments('seq').primary()
        table.string('user_id').notNullable()
        table.string('chat_id').notNullable()
        table.boolean('favorited_by_user').notNullable().defaultTo(false)
        table.index('user_id', 'idx_ucl_user_id')
        table.index('chat_id', 'idx_ucl_chat_id')
        table.unique(['user_id', 'chat_id'], 'idx_unique_user_chat')
    }],
    ['ChatAdminLinker', (table) => {
        table.increments('key_id').primary()
        table.string('chat_id').notNullable().references('id').inTable('Chats').onDelete('CASCADE')
        table.string('user_id').notNullable().references('id').inTable('Users').onDelete('CASCADE')
        table.string('role').defaultTo('admin')
        table.json('permissions').defaultTo('{}')
        table.unique(['chat_id', 'user_id'], 'idx_unique_chat_admin')
        table.index('chat_id', 'idx_chat_admins_chat')
    }],
    ['Messages', (table) => {
        table.increments('key_id').primary()
        table.integer('id').notNullable()
        table.string('chat_id').notNullable().index()
        table.string('sender_user_id')
        table.boolean('system')
        table.string('text').notNullable()
        table.text('entities').notNullable().defaultTo('[]')
        table.bigInteger('time').notNullable()
        table.bigInteger('edited_at')
        table.unique(['chat_id', 'id'], 'idx_chat_id')
    }],
    ['FilesMap', (table) => {
        table.increments('key_id').primary()
        table.string('hash').unique().notNullable()
        table.string('first_upload_file_name')
        table.string('belong_to_chat_id')
        table.bigInteger('uploaded_at').notNullable()
        table.string('mime').notNullable()
        table.bigInteger('last_used_time')
    }],
    ['Meetings', (table) => {
        table.string('id').primary()
        table.string('chat_id').notNullable().index('idx_meetings_chat')
        table.string('room').notNullable()
        table.string('starter_user_id').notNullable()
        table.string('title')
        table.bigInteger('created_at').notNullable()
        table.bigInteger('last_active_at')
    }],
    ['OAuthIdentities', (table) => {
        table.increments('key_id').primary()
        table.string('provider').notNullable()
        table.string('subject').notNullable()
        table.string('user_id').notNullable()
        table.bigInteger('created_at').notNullable()
        table.unique(['provider', 'subject'], 'idx_unique_provider_subject')
        table.index('user_id', 'idx_oauth_user_id')
    }],
    ['UserE2EKeys', (table) => {
        table.string('user_id').notNullable()
        table.integer('key_version').notNullable()
        table.string('public_key').notNullable()
        table.text('encrypted_private_key').notNullable()
        table.string('kdf_salt').notNullable()
        table.string('kdf_params').notNullable()
        table.string('priv_nonce').notNullable()
        table.bigInteger('created_at').notNullable()
        table.primary(['user_id', 'key_version'])
    }],
    ['StickerPacks', (table) => {
        table.string('id').primary()
        table.string('title').notNullable()
        table.string('author_user_id').notNullable()
        table.string('cover_file_hash')
        table.bigInteger('created_at').notNullable()
        table.bigInteger('updated_at').notNullable()
        table.index('author_user_id', 'idx_sticker_pack_author')
    }],
    ['Stickers', (table) => {
        table.string('pack_id').notNullable()
        table.string('hash').notNullable()
        table.string('mime').notNullable()
        table.string('emoji')
        table.integer('sort').notNullable().defaultTo(0)
        table.primary(['pack_id', 'hash'])
        table.index('pack_id', 'idx_sticker_pack')
    }],
    ['UserStickerPacks', (table) => {
        table.string('user_id').notNullable()
        table.string('pack_id').notNullable()
        table.bigInteger('created_at').notNullable()
        table.primary(['user_id', 'pack_id'])
        table.index('user_id', 'idx_user_sticker_pack')
    }],
    ['UserRemarks', (table) => {
        table.string('user_id').notNullable()
        table.string('target_user_id').notNullable()
        table.string('remark').notNullable()
        table.primary(['user_id', 'target_user_id'])
        table.index('user_id', 'idx_user_remarks_user_id')
    }],
    ['UploadSessions', (table) => {
        table.uuid('upload_id').primary()
        table.string('user_id').notNullable()
        table.bigInteger('total_size').notNullable()
        table.bigInteger('offset').defaultTo(0)
        table.string('file_name').notNullable()
        table.string('mime').notNullable()
        table.string('belong_to_chat_id')
        table.string('expected_hash')
        table.string('status').defaultTo('pending')
        table.string('temp_path').notNullable()
        table.bigInteger('created_at').notNullable()
        table.bigInteger('updated_at').notNullable()
        table.bigInteger('expires_at').notNullable()
    }],
]

export async function up(knex: Knex) {
    for (const [name, build] of tables) {
        if (!await knex.schema.hasTable(name)) await knex.schema.createTable(name, build)
    }

    // 兼容旧版本数据库: Meetings 早期没有 last_active_at
    if (await knex.schema.hasTable('Meetings') && !await knex.schema.hasColumn('Meetings', 'last_active_at')) {
        await knex.schema.alterTable('Meetings', (table) => {
            table.bigInteger('last_active_at')
        })
    }
}

export async function down(knex: Knex) {
    for (const [name] of [...tables].reverse()) {
        if (await knex.schema.hasTable(name)) await knex.schema.dropTable(name)
    }
}
