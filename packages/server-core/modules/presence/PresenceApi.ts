import { Code, LingCatProto, Methods, Package } from 'lingcat-protocol'
import type { ISendPackageFunction } from '../../core/realtime/ISendPackageFunction.ts'
import type ConnectionRegistry from '../../core/realtime/ConnectionRegistry.ts'
import TokenManager from '../../core/auth/TokenManager.ts'
import sendError from '../../core/realtime/sendError.ts'

export default class PresenceApi {
    static async onCall(sendPackage: ISendPackageFunction, mPackage: Package, connections: ConnectionRegistry) {
        switch (mPackage.method_id) {
            case Methods.Get_Online_Status_Request: {
                const data = LingCatProto.methods.Get_Online_Status_Request.decode(mPackage.data)

                try {
                    await TokenManager.verifyAccessToken(data.accessToken)
                } catch {
                    return sendError(sendPackage, mPackage.method_id, 'Token is invalid', Code.UnAuthorized)
                }

                const ids = Array.from(new Set(data.userIds ?? [])).slice(0, 500)
                const statuses = ids.map((id) => ({
                    userId: id,
                    online: connections.isOnline(id),
                }))

                sendPackage(Package.encode({
                    method_id: Methods.Get_Online_Status_Response,
                    flags: 0,
                    data: LingCatProto.methods.Get_Online_Status_Response.encode({ statuses }).finish(),
                }))
                break
            }
            default: {
                return false
            }
        }
        return true
    }
}
