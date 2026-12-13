using ProtoMethods = Lingcat.Methods;

namespace LingCat.ClientProtocol.Client;

/// <summary>消息发送、分页与编辑 API。</summary>
public static class MessageApi
{
    public sealed record RecallChatMessageOptions(string AccessToken, string ChatId, uint MessageId, int TimeoutMs = 20000);

    /// <summary>撤回自己发送的消息。</summary>
    public static Task RecallChatMessageAsync(LingCatClient client, RecallChatMessageOptions options)
    {
        var request = new ProtoMethods.Recall_Chat_Message_Request
        {
            AccessToken = options.AccessToken,
            ChatId = options.ChatId,
            MessageId = options.MessageId,
        };
        return client.InvokeAndDecodeAsync(
            Methods.Recall_Chat_Message_Request,
            request,
            ProtoMethods.Recall_Chat_Message_Response.Parser,
            options.TimeoutMs);
    }

    public sealed record GetChatMessagesOptions(
        string AccessToken,
        string ChatId,
        uint? Before = null,
        uint? After = null,
        uint? Limit = null,
        int TimeoutMs = 20000);

    public sealed record ChatMessagesPage(
        IReadOnlyList<Message> Messages,
        bool HasMore,
        uint? NextCursor);

    /// <summary>获取对话的消息。</summary>
    public static async Task<IReadOnlyList<Message>> GetChatMessagesAsync(
        LingCatClient client,
        GetChatMessagesOptions options)
    {
        return (await GetChatMessagesPageAsync(client, options).ConfigureAwait(false)).Messages;
    }

    /// <summary>获取一页消息和历史游标。</summary>
    public static async Task<ChatMessagesPage> GetChatMessagesPageAsync(
        LingCatClient client,
        GetChatMessagesOptions options)
    {
        var request = new ProtoMethods.Get_Chat_Messages_Request
        {
            AccessToken = options.AccessToken,
            ChatId = options.ChatId,
        };

        if (options.Before.HasValue) request.Before = options.Before.Value;
        if (options.After.HasValue) request.After = options.After.Value;
        if (options.Limit.HasValue) request.Limit = options.Limit.Value;

        var response = await client.InvokeAndDecodeAsync(
            Methods.Get_Chat_Messages_Request,
            request,
            ProtoMethods.Get_Chat_Messages_Response.Parser,
            options.TimeoutMs).ConfigureAwait(false);

        return new ChatMessagesPage(
            response.Messages.Select(ProtoMapping.ToMessage).ToArray(),
            response.HasMore,
            response.HasNextCursor ? response.NextCursor : null);
    }

    public sealed record SearchChatMessagesOptions(
        string AccessToken,
        string Query,
        string? ChatId = null,
        uint Limit = 30,
        uint Offset = 0,
        int TimeoutMs = 20000);

    public sealed record MessageSearchPage(IReadOnlyList<Message> Messages, bool HasMore);

    /// <summary>搜索当前用户可见的消息；不传 ChatId 时跨会话搜索。</summary>
    public static async Task<MessageSearchPage> SearchChatMessagesAsync(
        LingCatClient client,
        SearchChatMessagesOptions options)
    {
        var request = new ProtoMethods.Search_Chat_Messages_Request
        {
            AccessToken = options.AccessToken,
            Query = options.Query,
            Limit = options.Limit,
            Offset = options.Offset,
        };
        if (!string.IsNullOrWhiteSpace(options.ChatId)) request.ChatId = options.ChatId;
        var response = await client.InvokeAndDecodeAsync(
            Methods.Search_Chat_Messages_Request,
            request,
            ProtoMethods.Search_Chat_Messages_Response.Parser,
            options.TimeoutMs).ConfigureAwait(false);
        return new MessageSearchPage(response.Messages.Select(ProtoMapping.ToMessage).ToArray(), response.HasMore);
    }

    public sealed record SendChatMessageOptions(
        string AccessToken,
        string ChatId,
        string Text,
        IReadOnlyList<MessageEntity>? Entities = null,
        string? ClientMessageId = null,
        int TimeoutMs = 20000);

    /// <summary>发送消息，返回该消息的 ID。</summary>
    public static async Task<uint> SendChatMessageAsync(
        LingCatClient client,
        SendChatMessageOptions options)
    {
        var request = new ProtoMethods.Send_Chat_Message_Request
        {
            AccessToken = options.AccessToken,
            ChatId = options.ChatId,
            Text = options.Text,
        };

        if (options.Entities is not null)
        {
            request.Entities.AddRange(options.Entities.Select(ProtoMapping.ToProto));
        }
        if (!string.IsNullOrWhiteSpace(options.ClientMessageId))
        {
            request.ClientMessageId = options.ClientMessageId;
        }

        var response = await client.InvokeAndDecodeAsync(
            Methods.Send_Chat_Message_Request,
            request,
            ProtoMethods.Send_Chat_Message_Response.Parser,
            options.TimeoutMs).ConfigureAwait(false);

        return response.Id;
    }

    public sealed record EditChatMessageOptions(
        string AccessToken,
        string ChatId,
        uint MessageId,
        string Text,
        IReadOnlyList<MessageEntity>? Entities = null,
        int TimeoutMs = 20000);

    /// <summary>编辑消息。</summary>
    public static Task EditChatMessageAsync(LingCatClient client, EditChatMessageOptions options)
    {
        var request = new ProtoMethods.Edit_Chat_Message_Request
        {
            AccessToken = options.AccessToken,
            ChatId = options.ChatId,
            MessageId = options.MessageId,
            Text = options.Text,
        };

        if (options.Entities is not null)
        {
            request.Entities.AddRange(options.Entities.Select(ProtoMapping.ToProto));
        }

        return client.InvokeAndDecodeAsync(
            Methods.Edit_Chat_Message_Request,
            request,
            ProtoMethods.Edit_Chat_Message_Response.Parser,
            options.TimeoutMs);
    }
}
