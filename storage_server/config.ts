import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export interface StorageServerConfig {
    hostname: string
    port: number
    data_dir: string
    token: string
}

export function loadStorageConfig(env = process.env, cwd = process.cwd()): StorageServerConfig {
    const configPath = resolve(cwd, env.LINGCAT_STORAGE_CONFIG ?? 'lingcat_storage/config.json')
    let settings: Partial<StorageServerConfig> = {}
    let source: string | undefined
    try {
        source = readFileSync(configPath, 'utf8')
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || env.LINGCAT_STORAGE_CONFIG !== undefined) throw error
    }
    if (source !== undefined) {
        const parsed: unknown = JSON.parse(source)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('Storage config must be a JSON object')
        }
        settings = parsed
    }

    const hostname = env.LINGCAT_STORAGE_HOST ?? settings.hostname ?? '127.0.0.1'
    const port = env.LINGCAT_STORAGE_PORT === undefined ? settings.port ?? 3602 : Number(env.LINGCAT_STORAGE_PORT)
    const directory = env.LINGCAT_STORAGE_DIR ?? settings.data_dir ?? './lingcat_storage'
    const token = env.LINGCAT_STORAGE_TOKEN ?? settings.token
    if (typeof hostname !== 'string' || !hostname || /[\s/]/.test(hostname)) {
        throw new Error('Storage hostname must be a hostname or IP address')
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Storage port must be an integer from 1 to 65535')
    if (typeof directory !== 'string' || !directory.trim()) throw new Error('Storage data_dir must be a non-empty path')
    if (typeof token !== 'string' || !/^[\x21-\x7e]{32,}$/.test(token)) {
        throw new Error('Set storage token or LINGCAT_STORAGE_TOKEN to at least 32 visible ASCII characters')
    }
    return { hostname, port, data_dir: resolve(cwd, directory), token }
}
