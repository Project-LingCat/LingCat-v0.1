import type { Knex } from 'knex'
import { Code, type IChat, type ChatType, AvailableChatSettings } from 'lingcat-protocol'
import crypto from 'node:crypto'
import { db } from "../../../core/database/db.ts"
import DirectChatDataBase from "./DirectChatDataBase.ts"

interface IServerChat extends IChat {
    created_at: number
}

const tableName = 'Chats'

export default class ChatDataBase {
    static async createGroup({
        unique,
        title,
    }: {
        unique?: string | null
        title: string
    }) {
        return await this.createChat({
            unique,
            type: 'group',
            title,
        })
    }
    static async createOrGetPrivate({
        a,
        b,
    }: {
        a: string
        b: string
    }) {
        const [userA, userB] = [a, b].sort()
        const id = [userA, userB].join('_')
        const chat = await this.queryChatById(id)
        if (chat != null) {
            await DirectChatDataBase.upsert(chat.id, userA, userB)
            return chat.id
        }

        const chatId = await this.createChat({
            type: 'private',
            id,
        })
        await DirectChatDataBase.upsert(chatId, userA, userB)
        return chatId
    }
    static async createChat({
        type,
        unique,
        title,
        id,
    }: {
        type: ChatType
        unique?: string | null
        title?: string | null
        id?: string | null
    }) {
        try {
            id = id || crypto.randomUUID()
            await db<IServerChat>(tableName).insert({
                type,
                created_at: Date.now(),
                chat_unique: unique,
                id,
                title,
            })
            return id
        } catch (e) {
            const s = e + ''
            if (s.indexOf('UNIQUE') != -1 && s.indexOf('unique') != -1)
                throw { message: '标识符重复!', cause: e, code: Code.Bad_Request }
            else
                throw { message: s, cause: e, code: Code.Internal_Server_Error }
        }
    }

    static async queryChatById(id: string) {
        return await db<IServerChat>(tableName).where('id', id).first()
    }
    static async queryChatByUnique(unique: string) {
        return await db<IServerChat>(tableName).where('chat_unique', unique).first()
    }
    static async queryUserByIdOrUnique(id_or_unique: string) {
        return await this.queryChatById(id_or_unique) || await this.queryChatByUnique(id_or_unique)
    }

    static async updateLastMessage(id: string, msg_id: number, msg_time: number, trx: Knex | Knex.Transaction = db) {
        await trx<IServerChat>(tableName)
            .update({
                last_message_id: msg_id,
                last_message_time: msg_time
            })
            .where('id', id)
    }
    static async updateTitle(id: string, title: string) {
        await db<IServerChat>(tableName).update({ title }).where('id', id)
    }
    static async updateUnique(id: string, unique: string) {
        try {
            await db<IServerChat>(tableName).update({ chat_unique: unique }).where('id', id)
        } catch (e) {
            const s = e + ''
            if (s.indexOf('UNIQUE') != -1 && s.indexOf('chat_unique') != -1)
                throw { message: '标识符重复!', cause: e, code: Code.Bad_Request }
            else
                throw { message: s, cause: e, code: Code.Internal_Server_Error }
        }
    }
    static async updateAvatarFileHash(id: string, avatar_file_hash: string | null) {
        await db<IServerChat>('Chats')
            .update({ avatar_file_hash })
            .where('id', id);
    }
    static async updateDescription(id: string, description: string) {
        await db<IServerChat>('Chats')
            .update({ description })
            .where('id', id);
    }

    static async updateSettings(id: string, settings: object) {
        await db<IServerChat>(tableName).update({ settings: JSON.stringify(settings) }).where('id', id)
    }
    static async updateSetting(id: string, key: string, value: string | boolean | number | Array<any>) {
        if (this.settings[key] == null)
            throw { message: '设置项 ' + key + ' 不存在!', code: Code.Bad_Request }
        if (this.settings[key] != typeof value)
            if (this.settings[key] == 'array') {
                if (!(value instanceof Array))
                    throw { message: '设置项 ' + key + ' 值类型错误!', code: Code.Bad_Request }
            } else {
                throw { message: '设置项 ' + key + ' 值类型错误!', code: Code.Bad_Request }
            }
        const chat = await this.queryChatById(id)
        if (!chat)
            throw { message: '对话不存在!', code: Code.Not_Found }
        const settings = JSON.parse(chat.settings)
        settings[key] = value
        this.updateSettings(id, settings)
    }

    static settings = AvailableChatSettings
}
