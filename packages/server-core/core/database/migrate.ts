import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { db } from './db.ts'

const coreMigrations = fileURLToPath(new URL('./migrations', import.meta.url))
const modulesDirectory = fileURLToPath(new URL('../../modules', import.meta.url))

function migrationDirectories() {
    const directories = [coreMigrations]
    for (const entry of readdirSync(modulesDirectory, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        const directory = join(modulesDirectory, entry.name, 'migrations')
        if (existsSync(directory)) directories.push(directory)
    }
    return directories
}

function migrationConfig() {
    return {
        directory: migrationDirectories(),
        loadExtensions: ['.ts'],
        tableName: 'schema_migrations',
    }
}

export async function runMigrations() {
    return await db.migrate.latest(migrationConfig())
}

export async function rollbackMigrations() {
    return await db.migrate.rollback(migrationConfig(), true)
}
