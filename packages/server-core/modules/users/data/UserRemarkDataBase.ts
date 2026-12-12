import { db } from '../../../core/database/db.ts'

export interface IServerUserRemark {
    user_id: string
    target_user_id: string
    remark: string
}

const tableName = 'UserRemarks'

export default class UserRemarkDataBase {
    /** 设置备注（空字符串 = 删除） */
    static async set(user_id: string, target_user_id: string, remark: string) {
        if (remark.length === 0) {
            await db(tableName).where({ user_id, target_user_id }).del()
        } else {
            await db(tableName)
                .insert({ user_id, target_user_id, remark })
                .onConflict(['user_id', 'target_user_id'])
                .merge()
        }
    }

    /** 拉取某用户设置的全部备注 */
    static async getAllByUser(user_id: string) {
        return await db<IServerUserRemark>(tableName).where({ user_id })
    }

    /** 清空某用户的所有备注（登出 / 删号用） */
    static async removeAllByUser(user_id: string) {
        await db(tableName).where({ user_id }).del()
    }
}