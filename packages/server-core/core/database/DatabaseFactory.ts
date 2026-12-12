import knex, { type Knex } from 'knex'
import pg from 'pg'
import { join } from 'node:path'

pg.types.setTypeParser(20, (value) => value === null ? null : Number(value))

export interface DatabaseSettings {
    client?: 'sqlite3' | 'postgres'
    /** SQLite 文件路径；相对路径按进程工作目录解析 */
    filename?: string
    /** PostgreSQL 连接串 */
    url?: string
    pool?: { min?: number, max?: number }
}

export function resolveDatabaseClient(settings?: DatabaseSettings): 'sqlite3' | 'postgres' {
    const env = process.env.LINGCAT_DATABASE_CLIENT
    if (env === 'postgres' || env === 'sqlite3') return env
    if (settings?.client === 'postgres' || settings?.client === 'sqlite3') return settings.client
    return process.env.LINGCAT_DATABASE_URL ? 'postgres' : 'sqlite3'
}

export function createDatabase(settings: DatabaseSettings | undefined, baseDataPath: string): Knex {
    const client = resolveDatabaseClient(settings)
    if (client === 'postgres') {
        const connection = settings?.url ?? process.env.LINGCAT_DATABASE_URL
        if (!connection) throw new Error('database.url or LINGCAT_DATABASE_URL is required for PostgreSQL')
        return knex({
            client: 'pg',
            connection,
            pool: settings?.pool,
        })
    }

    return knex({
        client: 'sqlite3',
        connection: {
            filename: settings?.filename ?? join(baseDataPath, 'LingCat.db'),
        },
        useNullAsDefault: true,
    })
}
