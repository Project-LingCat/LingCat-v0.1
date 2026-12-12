import { fileURLToPath } from 'node:url'
import { db } from './db.ts'

const migrationsDirectory = fileURLToPath(new URL('./migrations', import.meta.url))

export async function runMigrations() {
    return await db.migrate.latest({
        directory: migrationsDirectory,
        loadExtensions: ['.ts'],
        tableName: 'schema_migrations',
    })
}

export async function rollbackMigrations() {
    return await db.migrate.rollback({
        directory: migrationsDirectory,
        loadExtensions: ['.ts'],
        tableName: 'schema_migrations',
    }, true)
}
