using System.Text.Json;
using ProtoMethods = Lingcat.Methods;
using ProtoClasses = Lingcat.Classes;

namespace LingCat.ClientProtocol.Client;

/// <summary>群组、成员与管理员相关 API。</summary>
public static class GroupApi
{
    public sealed record AddChatAdminOptions(
        string AccessToken,
        string ChatId,
        string TargetUserId,
        IReadOnlyDictionary<string, bool>? Permissions = null,
        int TimeoutMs = 20000);

    /// <summary>添加管理员（仅群主可操作）。</summary>
    public static Task AddChatAdminAsync(LingCatClient client, AddChatAdminOptions options)
    {
        var request = new ProtoMethods.Add_Chat_Admin_Request
        {
            AccessToken = options.AccessToken,
            ChatId = options.ChatId,
            TargetUserId = options.TargetUserId,
        };

        if (options.Permissions is not null)
        {
            request.Permissions = JsonSerializer.Serialize(options.Permissions);
        }

        return client.InvokeAndDecodeAsync(
            Methods.Add_Chat_Admin_Request,
            request,
            ProtoMethods.Add_Chat_Admin_Response.Parser,
            options.TimeoutMs);
    }

    public sealed record EditChatAdminPermissionsOptions(
        string AccessToken,
        string ChatId,
        string TargetUserId,
        IReadOnlyDictionary<string, bool> Permissions,
        int TimeoutMs = 20000);

    /// <summary>修改管理员权限。</summary>
    public static Task EditChatAdminPermissionsAsync(
        LingCatClient client,
        EditChatAdminPermissionsOptions options)
    {
        var request = new ProtoMethods.Edit_Chat_Admin_Permissions_Request
        {
            AccessToken = options.AccessToken,
            ChatId = options.ChatId,
            TargetUserId = options.TargetUserId,
            Permissions = JsonSerializer.Serialize(options.Permissions),
        };

        return client.InvokeAndDecodeAsync(
            Methods.Edit_Chat_Admin_Permissions_Request,
            request,
            ProtoMethods.Edit_Chat_Admin_Permissions_Response.Parser,
            options.TimeoutMs);
    }

    public sealed record RemoveChatAdminOptions(
        string AccessToken,
        string ChatId,
        string TargetUserId,
        int TimeoutMs = 20000);

    /// <summary>删除管理员。</summary>
    public static Task RemoveChatAdminAsync(LingCatClient client, RemoveChatAdminOptions options)
    {
        var request = new ProtoMethods.Remove_Chat_Admin_Request
        {
            AccessToken = options.AccessToken,
            ChatId = options.ChatId,
            TargetUserId = options.TargetUserId,
        };

        return client.InvokeAndDecodeAsync(
            Methods.Remove_Chat_Admin_Request,
            request,
            ProtoMethods.Remove_Chat_Admin_Response.Parser,
            options.TimeoutMs);
    }

    public sealed record JoinChatOptions(
        string AccessToken,
        string ChatId,
        string? Answer = null,
        int TimeoutMs = 20000);

    /// <summary>加入对话。</summary>
    public static async Task<JoinChatResult> JoinChatAsync(LingCatClient client, JoinChatOptions options)
    {
        var request = new ProtoMethods.Join_Chat_Request
        {
            AccessToken = options.AccessToken,
            ChatId = options.ChatId,
        };

        if (options.Answer is not null) request.Answer = options.Answer;

        var response = await client.InvokeAndDecodeAsync(
            Methods.Join_Chat_Request,
            request,
            ProtoMethods.Join_Chat_Response.Parser,
            options.TimeoutMs).ConfigureAwait(false);

        return new JoinChatResult { PendingApproval = response.PendingApproval };
    }

    public sealed record ListJoinRequestsOptions(
        string AccessToken,
        string ChatId,
        uint Limit = 100,
        int TimeoutMs = 20000);

    /// <summary>列出待审批的入群申请（需要 approve 权限）。</summary>
    public static async Task<IReadOnlyList<JoinRequest>> ListJoinRequestsAsync(
        LingCatClient client,
        ListJoinRequestsOptions options)
    {
        var request = new ProtoMethods.List_Join_Requests_Request
        {
            AccessToken = options.AccessToken,
            ChatId = options.ChatId,
            Limit = options.Limit,
        };
        var response = await client.InvokeAndDecodeAsync(
            Methods.List_Join_Requests_Request,
            request,
            ProtoMethods.List_Join_Requests_Response.Parser,
            options.TimeoutMs).ConfigureAwait(false);
        return response.Requests.Select(item => new JoinRequest
        {
            Id = item.Id,
            ChatId = item.ChatId,
            UserId = item.UserId,
            Answer = item.HasAnswer ? item.Answer : null,
            Status = item.Status,
            CreatedAt = item.CreatedAt,
        }).ToArray();
    }

    public sealed record ReviewJoinRequestOptions(
        string AccessToken,
        string RequestId,
        bool Approve,
        int TimeoutMs = 20000);

    /// <summary>批准或拒绝入群申请。</summary>
    public static async Task<bool> ReviewJoinRequestAsync(
        LingCatClient client,
        ReviewJoinRequestOptions options)
    {
        var request = new ProtoMethods.Review_Join_Request_Request
        {
            AccessToken = options.AccessToken,
            RequestId = options.RequestId,
            Approve = options.Approve,
        };
        var response = await client.InvokeAndDecodeAsync(
            Methods.Review_Join_Request_Request,
            request,
            ProtoMethods.Review_Join_Request_Response.Parser,
            options.TimeoutMs).ConfigureAwait(false);
        return response.Approved;
    }

    public sealed record RemoveChatMemberOptions(
        string AccessToken,
        string ChatId,
        string TargetUserId,
        int TimeoutMs = 20000);

    /// <summary>移除群成员。</summary>
    public static Task RemoveChatMemberAsync(
        LingCatClient client,
        RemoveChatMemberOptions options)
    {
        var request = new ProtoMethods.Remove_Chat_Member_Request
        {
            AccessToken = options.AccessToken,
            ChatId = options.ChatId,
            TargetUserId = options.TargetUserId,
        };

        return client.InvokeAndDecodeAsync(
            Methods.Remove_Chat_Member_Request,
            request,
            ProtoMethods.Remove_Chat_Member_Response.Parser,
            options.TimeoutMs);
    }

    public sealed record UpdateChatSettingsOptions(
        string AccessToken,
        string ChatId,
        IReadOnlyDictionary<string, object?> Settings,
        int TimeoutMs = 20000);

    /// <summary>更新群设置（JSON 格式）。</summary>
    public static Task UpdateChatSettingsAsync(
        LingCatClient client,
        UpdateChatSettingsOptions options)
    {
        var request = new ProtoMethods.Update_Chat_Settings_Request
        {
            AccessToken = options.AccessToken,
            ChatId = options.ChatId,
            Settings = JsonSerializer.Serialize(options.Settings),
        };

        return client.InvokeAndDecodeAsync(
            Methods.Update_Chat_Settings_Request,
            request,
            ProtoMethods.Update_Chat_Settings_Response.Parser,
            options.TimeoutMs);
    }

    public sealed record UpdateChatProfileOptions(
        string AccessToken,
        string ChatId,
        string? AvatarFileHash = null,
        string? Title = null,
        string? Description = null,
        string? Unique = null,
        int TimeoutMs = 20000);

    /// <summary>更新群资料（头像、标题、描述）。</summary>
    public static Task UpdateChatProfileAsync(
        LingCatClient client,
        UpdateChatProfileOptions options)
    {
        var request = new ProtoMethods.Update_Chat_Profile_Request
        {
            AccessToken = options.AccessToken,
            ChatId = options.ChatId,
        };

        if (options.AvatarFileHash is not null) request.AvatarFileHash = options.AvatarFileHash;
        if (options.Title is not null) request.Title = options.Title;
        if (options.Description is not null) request.Description = options.Description;
        if (options.Unique is not null) request.Unique = options.Unique;

        return client.InvokeAndDecodeAsync(
            Methods.Update_Chat_Profile_Request,
            request,
            ProtoMethods.Update_Chat_Profile_Response.Parser,
            options.TimeoutMs);
    }

    public sealed record GetChatAdminsOptions(
        string AccessToken,
        string ChatId,
        int TimeoutMs = 20000);

    /// <summary>获取群管理员列表。</summary>
    public static async Task<IReadOnlyList<ChatAdmin>> GetChatAdminsAsync(
        LingCatClient client,
        GetChatAdminsOptions options)
    {
        var request = new ProtoMethods.Get_Chat_Admins_Request
        {
            AccessToken = options.AccessToken,
            ChatId = options.ChatId,
        };

        var response = await client.InvokeAndDecodeAsync(
            Methods.Get_Chat_Admins_Request,
            request,
            ProtoMethods.Get_Chat_Admins_Response.Parser,
            options.TimeoutMs).ConfigureAwait(false);

        return response.Admins.Select(ProtoMapping.ToChatAdmin).ToArray();
    }

    public sealed record GetChatMembersOptions(
        string AccessToken,
        string ChatId,
        int TimeoutMs = 20000);

    /// <summary>获取群成员列表。</summary>
    public static async Task<IReadOnlyList<User>> GetChatMembersAsync(
        LingCatClient client,
        GetChatMembersOptions options)
    {
        var request = new ProtoMethods.Get_Chat_Members_Request
        {
            AccessToken = options.AccessToken,
            ChatId = options.ChatId,
        };

        var response = await client.InvokeAndDecodeAsync(
            Methods.Get_Chat_Members_Request,
            request,
            ProtoMethods.Get_Chat_Members_Response.Parser,
            options.TimeoutMs).ConfigureAwait(false);

        return response.Members.Select(ProtoMapping.ToUser).ToArray();
    }

    public sealed record CreateGroupOptions(
        string AccessToken,
        string Title,
        string? Unique = null,
        int TimeoutMs = 20000);

    /// <summary>创建群组，返回 chat_id。</summary>
    public static async Task<string> CreateGroupAsync(LingCatClient client, CreateGroupOptions options)
    {
        var request = new ProtoMethods.Create_Group_Request
        {
            AccessToken = options.AccessToken,
            Title = options.Title,
        };

        if (options.Unique is not null) request.Unique = options.Unique;

        var response = await client.InvokeAndDecodeAsync(
            Methods.Create_Group_Request,
            request,
            ProtoMethods.Create_Group_Response.Parser,
            options.TimeoutMs).ConfigureAwait(false);

        return response.ChatId;
    }
}
