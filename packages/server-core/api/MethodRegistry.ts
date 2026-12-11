import type { Package } from 'lingcat-protocol'
import type { ISendPackageFunction } from './ISendPackageFunction.ts'
import type ConnectionRegistry from './ConnectionRegistry.ts'

export interface MethodContext {
    sendPackage: ISendPackageFunction
    mPackage: Package
    connections: ConnectionRegistry
    userId?: string
    sessionId?: string
}

export type MethodHandler = (context: MethodContext) => boolean | Promise<boolean>

export default class MethodRegistry {
    private handlers: MethodHandler[] = []

    register(handler: MethodHandler) {
        this.handlers.push(handler)
        return this
    }

    async dispatch(context: MethodContext) {
        for (const handler of this.handlers) {
            if (await handler(context)) return true
        }
        return false
    }
}
