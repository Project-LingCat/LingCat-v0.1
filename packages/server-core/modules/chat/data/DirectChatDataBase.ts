import { db } from '../../../core/database/db.ts'

export interface IDirectChat {
    chat_id: string
    user_a_id: string
    user_b_id: string
}

export default class DirectChatDataBase {
    static normalize(a: string, b: string) {
        return a < b ? [a, b] as const : [b, a] as const
    }

    static async upsert(chat_id: string, a: string, b: string) {
        if (a === b) return
        const [user_a_id, user_b_id] = this.normalize(a, b)
        await db<IDirectChat>('DirectChats')
            .insert({ chat_id, user_a_id, user_b_id })
            .onConflict('chat_id')
            .ignore()
    }

    static async queryByChatId(chat_id: string) {
        return await db<IDirectChat>('DirectChats').where('chat_id', chat_id).first()
    }

    static async queryByPair(a: string, b: string) {
        const [user_a_id, user_b_id] = this.normalize(a, b)
        return await db<IDirectChat>('DirectChats').where({ user_a_id, user_b_id }).first()
    }

    static async isParticipant(chat_id: string, user_id: string) {
        const direct = await this.queryByChatId(chat_id)
        return !!direct && (direct.user_a_id === user_id || direct.user_b_id === user_id)
    }
}
