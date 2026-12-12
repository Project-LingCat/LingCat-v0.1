import NotificationDataBase from './NotificationDataBase.ts'

export default class NotificationService {
    static async create(user_id: string, type: string, title: string, body: string, chat_id?: string) {
        await NotificationDataBase.create({
            user_id,
            type,
            title,
            body,
            chat_id: chat_id ?? null,
        })
    }

    static async security(user_id: string, title: string, body: string) {
        await this.create(user_id, 'security', title, body)
    }
}
