using ProtoMethods = Lingcat.Methods;

namespace LingCat.ClientProtocol.Client;

/// <summary>通知中心 API。</summary>
public static class NotificationApi
{
    public sealed record NotificationItem(
        string Id,
        string Type,
        string? Title,
        string? Body,
        string? ChatId,
        uint? MessageId,
        ulong CreatedAt,
        ulong? ReadAt)
    {
        public bool IsUnread => ReadAt is null;
    }

    public sealed record NotificationPage(IReadOnlyList<NotificationItem> Notifications, uint UnreadCount);

    public sealed record ListNotificationsOptions(string AccessToken, uint? Limit = null, int TimeoutMs = 20000);

    public static async Task<NotificationPage> ListAsync(LingCatClient client, ListNotificationsOptions options)
    {
        var request = new ProtoMethods.List_Notifications_Request { AccessToken = options.AccessToken };
        if (options.Limit.HasValue) request.Limit = options.Limit.Value;
        var response = await client.InvokeAndDecodeAsync(
            Methods.List_Notifications_Request,
            request,
            ProtoMethods.List_Notifications_Response.Parser,
            options.TimeoutMs).ConfigureAwait(false);
        return new NotificationPage(
            response.Notifications.Select(n => new NotificationItem(
                n.Id,
                n.Type,
                n.HasTitle ? n.Title : null,
                n.HasBody ? n.Body : null,
                n.HasChatId ? n.ChatId : null,
                n.HasMessageId ? n.MessageId : null,
                n.CreatedAt,
                n.HasReadAt ? n.ReadAt : null)).ToArray(),
            response.UnreadCount);
    }

    public sealed record MarkNotificationsReadOptions(
        string AccessToken,
        IReadOnlyList<string>? Ids = null,
        bool All = false,
        int TimeoutMs = 20000);

    public static async Task<uint> MarkReadAsync(LingCatClient client, MarkNotificationsReadOptions options)
    {
        var request = new ProtoMethods.Mark_Notifications_Read_Request
        {
            AccessToken = options.AccessToken,
            All = options.All,
        };
        if (options.Ids is not null) request.Ids.AddRange(options.Ids);
        var response = await client.InvokeAndDecodeAsync(
            Methods.Mark_Notifications_Read_Request,
            request,
            ProtoMethods.Mark_Notifications_Read_Response.Parser,
            options.TimeoutMs).ConfigureAwait(false);
        return response.UnreadCount;
    }
}
