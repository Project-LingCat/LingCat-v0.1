export interface HttpUser {
    id: string
    username?: string | null
    nickname: string
    description?: string | null
    avatarFileHash?: string | null
}

export interface HttpSessionResponse {
    userId?: string
    sessionId: string
    deviceId?: string | null
    accessToken: string
    refreshToken: string
    expiresAt: number
    accessExpiresAt: number
}

export interface HttpFileTicket {
    token: string
    url?: string
    header?: string
    baseUrl?: string
    query?: string
}

export interface HttpError {
    error: string
}
