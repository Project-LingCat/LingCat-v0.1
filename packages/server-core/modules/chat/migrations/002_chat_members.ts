import type { Knex } from 'knex'

const BATCH_SIZE = 500

async function insertIgnore(knex: Knex, table: string, rows: object[], conflict: string | string[]) {
    for (let offset = 0; offset < rows.length; offset += BATCH_SIZE) {
        await knex(table).insert(rows.slice(offset, offset + BATCH_SIZE)).onConflict(conflict).ignore()
    }
}

export async function up(knex: Knex) {
    if (!await knex.schema.hasTable('ChatMembers')) {
        await knex.schema.createTable('ChatMembers', (table) => {
            table.string('chat_id').notNullable().references('id').inTable('Chats').onDelete('CASCADE')
            table.string('user_id').notNullable().references('id').inTable('Users').onDelete('CASCADE')
            table.integer('last_read_message_id').notNullable().defaultTo(0)
            table.boolean('is_pinned').notNullable().defaultTo(false)
            table.boolean('is_muted').notNullable().defaultTo(false)
            table.boolean('is_archived').notNullable().defaultTo(false)
            table.boolean('favorited_by_user').notNullable().defaultTo(false)
            table.bigInteger('joined_at').notNullable().defaultTo(0)

            table.primary(['chat_id', 'user_id'])
            table.index('user_id', 'idx_chat_members_user')
            table.index('chat_id', 'idx_chat_members_chat')
        })
    }

    if (!await knex.schema.hasTable('DirectChats')) {
        await knex.schema.createTable('DirectChats', (table) => {
            table.string('chat_id').primary().references('id').inTable('Chats').onDelete('CASCADE')
            table.string('user_a_id').notNullable().references('id').inTable('Users').onDelete('CASCADE')
            table.string('user_b_id').notNullable().references('id').inTable('Users').onDelete('CASCADE')

            table.unique(['user_a_id', 'user_b_id'], 'idx_unique_direct_pair')
            table.index('user_a_id', 'idx_direct_user_a')
            table.index('user_b_id', 'idx_direct_user_b')
        })
    }

    if (!await knex.schema.hasTable('Groups')) {
        await knex.schema.createTable('Groups', (table) => {
            table.string('id').primary()
            table.string('chat_id').notNullable().unique().references('id').inTable('Chats').onDelete('CASCADE')
            table.string('name').notNullable().defaultTo('')
            table.string('owner_id').references('id').inTable('Users').onDelete('SET NULL')
            table.bigInteger('created_at').notNullable().defaultTo(0)

            table.index('owner_id', 'idx_groups_owner')
        })
    }

    if (!await knex.schema.hasTable('GroupMembers')) {
        await knex.schema.createTable('GroupMembers', (table) => {
            table.string('group_id').notNullable().references('id').inTable('Groups').onDelete('CASCADE')
            table.string('user_id').notNullable().references('id').inTable('Users').onDelete('CASCADE')
            table.string('role').notNullable().defaultTo('member')
            table.string('permissions').notNullable().defaultTo('{}')
            table.bigInteger('joined_at').notNullable().defaultTo(0)

            table.primary(['group_id', 'user_id'])
            table.index('group_id', 'idx_group_members_group')
            table.index('user_id', 'idx_group_members_user')
        })
    }

    const links = await knex('UserChatLinker as ucl')
        .join('Chats as c', 'ucl.chat_id', 'c.id')
        .join('Users as u', 'ucl.user_id', 'u.id')
        .select('ucl.user_id', 'ucl.chat_id', 'ucl.favorited_by_user', 'c.created_at')

    await insertIgnore(knex, 'ChatMembers', links.map((link) => ({
        chat_id: link.chat_id,
        user_id: link.user_id,
        favorited_by_user: !!link.favorited_by_user,
        joined_at: link.created_at,
    })), ['chat_id', 'user_id'])

    const directChats = await knex('Chats').where('type', 'private').select('id')
    const directRows: object[] = []
    for (const chat of directChats) {
        let [a, b] = String(chat.id).split('_')
        if (!a || !b) {
            const members = await knex('ChatMembers').where('chat_id', chat.id).orderBy('user_id').pluck('user_id')
            if (members.length !== 2) continue
            ;[a, b] = members
        }
        if (a === b) continue
        const [userA, userB] = a < b ? [a, b] : [b, a]
        directRows.push({ chat_id: chat.id, user_a_id: userA, user_b_id: userB })
    }
    await insertIgnore(knex, 'DirectChats', directRows, 'chat_id')

    const groupChats = await knex('Chats').where('type', 'group').select('id', 'title', 'created_at')
    const adminRows = await knex('ChatAdminLinker as cal')
        .join('Users as u', 'cal.user_id', 'u.id')
        .select('cal.chat_id', 'cal.user_id', 'cal.role', 'cal.permissions')
    const linkRows = await knex('UserChatLinker as ucl')
        .join('Users as u', 'ucl.user_id', 'u.id')
        .select('ucl.chat_id', 'ucl.user_id')

    const adminsByChat = new Map<string, typeof adminRows>()
    for (const admin of adminRows) {
        const list = adminsByChat.get(admin.chat_id) ?? []
        list.push(admin)
        adminsByChat.set(admin.chat_id, list)
    }
    const membersByChat = new Map<string, Set<string>>()
    for (const link of linkRows) {
        const members = membersByChat.get(link.chat_id) ?? new Set<string>()
        members.add(link.user_id)
        membersByChat.set(link.chat_id, members)
    }

    const groupRows: object[] = []
    const groupMemberRows: object[] = []
    for (const chat of groupChats) {
        const admins = adminsByChat.get(chat.id) ?? []
        const owner = admins.find((admin) => admin.role === 'owner')
        groupRows.push({
            id: chat.id,
            chat_id: chat.id,
            name: chat.title ?? '',
            owner_id: owner?.user_id ?? null,
            created_at: chat.created_at,
        })

        const members = new Set(membersByChat.get(chat.id) ?? [])
        for (const admin of admins) members.add(admin.user_id)
        const adminByUser = new Map(admins.map((admin) => [admin.user_id, admin]))
        for (const userId of members) {
            const admin = adminByUser.get(userId)
            groupMemberRows.push({
                group_id: chat.id,
                user_id: userId,
                role: admin?.role ?? 'member',
                permissions: admin?.permissions ?? '{}',
                joined_at: chat.created_at,
            })
        }
    }

    await insertIgnore(knex, 'Groups', groupRows, 'id')
    await insertIgnore(knex, 'GroupMembers', groupMemberRows, ['group_id', 'user_id'])
}

export async function down(knex: Knex) {
    for (const table of ['GroupMembers', 'Groups', 'DirectChats', 'ChatMembers']) {
        if (await knex.schema.hasTable(table)) await knex.schema.dropTable(table)
    }
}
