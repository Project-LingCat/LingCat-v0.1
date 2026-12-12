import type { Package } from 'lingcat-protocol'

export type PackageSender = (mPackage: Package) => void

export default class ConnectionRegistry {
    private clients = new Map<string, Map<string, PackageSender>>()

    register(user_id: string, session_id: string, sender: PackageSender) {
        const sessions = this.clients.get(user_id) ?? new Map<string, PackageSender>()
        sessions.set(session_id, sender)
        this.clients.set(user_id, sessions)
    }

    unregister(user_id: string, session_id: string) {
        const sessions = this.clients.get(user_id)
        if (!sessions) return
        sessions.delete(session_id)
        if (sessions.size === 0) this.clients.delete(user_id)
    }

    sendToUser(user_id: string, func: (sender: PackageSender) => void) {
        const sessions = this.clients.get(user_id)
        if (!sessions) return
        for (const sender of sessions.values()) func(sender)
    }

    isOnline(user_id: string) {
        return (this.clients.get(user_id)?.size ?? 0) > 0
    }

    connectionCount(user_id: string) {
        return this.clients.get(user_id)?.size ?? 0
    }

    clear() {
        this.clients.clear()
    }
}
