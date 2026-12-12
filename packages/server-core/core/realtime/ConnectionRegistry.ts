import type { Package } from 'lingcat-protocol'

export type PackageSender = (mPackage: Package) => void

interface ConnectionEntry {
    send: PackageSender
    disconnect?: () => void
}

export default class ConnectionRegistry {
    private clients = new Map<string, Map<string, ConnectionEntry>>()

    register(user_id: string, session_id: string, sender: PackageSender, disconnect?: () => void) {
        const sessions = this.clients.get(user_id) ?? new Map<string, ConnectionEntry>()
        sessions.set(session_id, { send: sender, disconnect })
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
        for (const entry of sessions.values()) func(entry.send)
    }

    disconnectSession(user_id: string, session_id: string) {
        const sessions = this.clients.get(user_id)
        const entry = sessions?.get(session_id)
        if (!entry) return
        sessions!.delete(session_id)
        if (sessions!.size === 0) this.clients.delete(user_id)
        try { entry.disconnect?.() } catch { /* ignore */ }
    }

    disconnectUserSessions(user_id: string, exceptSessionId?: string) {
        const sessions = this.clients.get(user_id)
        if (!sessions) return
        for (const [sessionId, entry] of [...sessions]) {
            if (sessionId === exceptSessionId) continue
            sessions.delete(sessionId)
            try { entry.disconnect?.() } catch { /* ignore */ }
        }
        if (sessions.size === 0) this.clients.delete(user_id)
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
