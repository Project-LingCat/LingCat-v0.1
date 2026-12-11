import { createServer } from 'node:http'
import { JournalMessageStore } from 'lingcat-storage-engine'
import { createMessageRpcApp } from './messageRpc.ts'
import { loadStorageConfig } from './config.ts'

const { hostname: host, port, data_dir: directory, token } = loadStorageConfig()

const store = await JournalMessageStore.open(directory)
const server = createServer(createMessageRpcApp(store, token))
try {
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, host, resolve)
    })
} catch (error) {
    await store.close()
    throw error
}
console.log(`[Storage RPC] Listening on ${host}:${port}`)

let stopping = false
function stop() {
    if (stopping) return
    stopping = true
    server.close(() => void store.close().catch(error => {
        console.error('[Storage RPC] Close failed', error)
        process.exitCode = 1
    }))
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
