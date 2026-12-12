import { config, base_data_path } from '../../config.ts'
import { createDatabase, resolveDatabaseClient } from './DatabaseFactory.ts'

export const databaseClient = resolveDatabaseClient(config.database)
export const db = createDatabase(config.database, base_data_path)

export async function checkDatabase() {
    await db.raw('select 1')
}

export async function closeDatabase() {
    await db.destroy()
}
