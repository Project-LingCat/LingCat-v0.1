import type { Package } from "lingcat-protocol";
import type ConnectionRegistry from './ConnectionRegistry.ts'

export function broadcastToUserClients(connections: ConnectionRegistry, user_id: string, func: (func: (mPackage: Package) => void) => void) {
    connections.sendToUser(user_id, func)
}
