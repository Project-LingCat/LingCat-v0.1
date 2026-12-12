import Package from './Package.ts'
import Methods from './Methods.ts'
import { type IUser, type IUserE2EKey, type IUserRemark, type INotification, type IChat, type ChatType, type IChatAdmin, type AdminRole, type IMessage, type IMessageEntity, AvailableChatSettings, AvailableChatAdminPermissions, type AvailableChatAdminPermission, type IChatSettings, type ISticker, type IStickerPack, type IJoinChatRequest } from './classes-interfaces.ts'
import { lingcat } from './lingcat-proto.js'
import Code from './Code.ts'
import SecureKey from './SecureKey.ts'
import { randomSha256Salt, sha256Hex } from './SecureKey.ts'
import { HTTP_CRYPTO_HEADERS, buildHttpAad, fromBase64, openHttpPayload, randomHttpRequestId, sealHttpPayload, toBase64 } from './HttpCrypto.ts'
import type { HttpEnvelope, HttpAadInput } from './HttpCrypto.ts'
import type { HttpUser, HttpSessionResponse, HttpFileTicket, HttpError } from './HttpApiTypes.ts'

export {
    Package,
    SecureKey,
    
    sha256Hex,
    randomSha256Salt,
    HTTP_CRYPTO_HEADERS,
    buildHttpAad,
    fromBase64,
    openHttpPayload,
    randomHttpRequestId,
    sealHttpPayload,
    toBase64,

    Methods,

    lingcat as LingCatProto,
    Code,
    AvailableChatSettings,
    AvailableChatAdminPermissions,
}

export type {
    IUser,
    IChat,
    IMessage,
    IMessageEntity,
    IJoinChatRequest,
    ChatType,
    IChatSettings,
    AvailableChatAdminPermission,
    AdminRole,
    IChatAdmin,
    IUserRemark,
    INotification,
    IUserE2EKey,
    ISticker,
    IStickerPack,
    HttpEnvelope,
    HttpAadInput,
    HttpUser,
    HttpSessionResponse,
    HttpFileTicket,
    HttpError,
}
