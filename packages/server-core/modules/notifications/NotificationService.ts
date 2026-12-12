import NotificationDataBase from './NotificationDataBase.ts'

export default class NotificationService {
    static async security(user_id: string, title: string, body: string) {
        await NotificationDataBase.create({
            user_id,
            type: 'security',
            title,
            body,
        })
    }
}
