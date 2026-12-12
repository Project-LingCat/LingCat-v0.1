using ProtoMethods = Lingcat.Methods;

namespace LingCat.ClientProtocol.Client;

/// <summary>会话列表、信息、收藏与已读 API。</summary>
public static class ChatApi
{
    public sealed record GetOrCreatePrivateChatOptions(
        string AccessToken,
        string TargetUserId,
        int TimeoutMs = 20000);

    /// <summary>创建/获取私聊对话的 ID。</summary>
    public static async Task<string> GetOrCreatePrivateChatAsync(
        LingCatClient client,
        GetOrCreatePrivateChatOptions options)
    {
        var request = new ProtoMethods.Get_Or_Create_Private_Chat_Request
        {
            AccessToken = options.AccessToken,
            TargetUserId = options.TargetUserId,
        };

        var response = await client.InvokeAndDecodeAsync(
            Methods.Get_Or_Create_Private_Chat_Request,
            request,
            ProtoMethods.Get_Or_Create_Private_Chat_Response.Parser,
            options.TimeoutMs).ConfigureAwait(false);

        return response.ChatId;
    }

    public sealed record GetAnotherUserFromPrivateChatOptions(
        string AccessToken,
        string TargetChatId,
        int TimeoutMs = 20000);

    /// <summary>
    /// 从私聊中获取另一个用户的 ID；若该私聊只有当前用户自己（如“已保存消息”），
    /// 则返回自己的 ID。
    /// </summary>
    public static async Task<string> GetAnotherUserFromPrivateChatAsync(
        LingCatClient client,
        GetAnotherUserFromPrivateChatOptions options)
    {
        var request = new ProtoMethods.Get_Another_User_From_Private_Chat_Request
        {
            AccessToken = options.AccessToken,
            TargetChatId = options.TargetChatId,
        };

        var response = await client.InvokeAndDecodeAsync(
            Methods.Get_Another_User_From_Private_Chat_Request,
            request,
            ProtoMethods.Get_Another_User_From_Private_Chat_Response.Parser,
            options.TimeoutMs).ConfigureAwait(false);

        return response.UserId;
    }

    public sealed record QueryChatInfoOptions(
        string AccessToken,
        string ChatId,
        int TimeoutMs = 20000);

    /// <summary>获取对话信息。</summary>
    public static async Task<Chat> QueryChatInfoAsync(
        LingCatClient client,
        QueryChatInfoOptions options)
    {
        var request = new ProtoMethods.Query_Chat_Info_Request
        {
            AccessToken = options.AccessToken,
            ChatId = options.ChatId,
        };

        var response = await client.InvokeAndDecodeAsync(
            Methods.Query_Chat_Info_Request,
            request,
            ProtoMethods.Query_Chat_Info_Response.Parser,
            options.TimeoutMs).ConfigureAwait(false);

        return ProtoMapping.ToChat(response.Info);
    }

    public sealed record MarkChatReadOptions(string AccessToken, string ChatId, uint MessageId, int TimeoutMs = 20000);

    /// <summary>标记会话已读到指定消息。</summary>
    public static Task MarkChatReadAsync(LingCatClient client, MarkChatReadOptions options)
    {
        var request = new ProtoMethods.Mark_Chat_Read_Request
        {
            AccessToken = options.AccessToken,
            ChatId = options.ChatId,
            MessageId = options.MessageId,
        };
        return client.InvokeAndDecodeAsync(
            Methods.Mark_Chat_Read_Request,
            request,
            ProtoMethods.Mark_Chat_Read_Response.Parser,
            options.TimeoutMs);
    }

    public sealed record GetMyChatsOptions(
        string AccessToken,
        uint? Limit = null,
        uint? Offset = null,
        int TimeoutMs = 20000);

    /// <summary>获取我的所有对话。</summary>
    public static async Task<IReadOnlyList<Chat>> GetMyChatsAsync(
        LingCatClient client,
        GetMyChatsOptions options)
    {
        var request = new ProtoMethods.Get_My_Chats_Request
        {
            AccessToken = options.AccessToken,
        };

        if (options.Limit.HasValue) request.Limit = options.Limit.Value;
        if (options.Offset.HasValue) request.Offset = options.Offset.Value;

        var response = await client.InvokeAndDecodeAsync(
            Methods.Get_My_Chats_Request,
            request,
            ProtoMethods.Get_My_Chats_Response.Parser,
            options.TimeoutMs).ConfigureAwait(false);

        return response.Chats.Select(ProtoMapping.ToChat).ToArray();
    }

    public sealed record SetChatFavouritedOptions(
        string AccessToken,
        string ChatId,
        bool Favourited,
        int TimeoutMs = 20000);

    /// <summary>设置对话的收藏状态。</summary>
    public static Task SetChatFavouritedAsync(
        LingCatClient client,
        SetChatFavouritedOptions options)
    {
        var request = new ProtoMethods.Set_Chat_Favourited_Request
        {
            AccessToken = options.AccessToken,
            ChatId = options.ChatId,
            Favourited = options.Favourited,
        };

        return client.InvokeAndDecodeAsync(
            Methods.Set_Chat_Favourited_Request,
            request,
            ProtoMethods.Set_Chat_Favourited_Response.Parser,
            options.TimeoutMs);
    }

    public sealed record GetMyFavouriteChatsOptions(
        string AccessToken,
        uint? Limit = null,
        uint? Offset = null,
        int TimeoutMs = 20000);

    /// <summary>
    /// 获取我的收藏对话。
    /// <para>已废弃：请使用 <see cref="GetMyChatsAsync"/> 返回的 <see cref="Chat.Favourited"/> 本地筛选。</para>
    /// </summary>
    public static async Task<IReadOnlyList<Chat>> GetMyFavouriteChatsAsync(
        LingCatClient client,
        GetMyFavouriteChatsOptions options)
    {
#pragma warning disable CS0612 // 兼容旧客户端的废弃接口
        var request = new ProtoMethods.Get_My_Favourite_Chats_Request
        {
            AccessToken = options.AccessToken,
        };

        if (options.Limit.HasValue) request.Limit = options.Limit.Value;
        if (options.Offset.HasValue) request.Offset = options.Offset.Value;

        var response = await client.InvokeAndDecodeAsync(
            Methods.Get_My_Favourite_Chats_Request,
            request,
            ProtoMethods.Get_My_Favourite_Chats_Response.Parser,
            options.TimeoutMs).ConfigureAwait(false);

        return response.Chats.Select(ProtoMapping.ToChat).ToArray();
#pragma warning restore CS0612
    }

    public sealed record SearchMyChatsOptions(
        string AccessToken,
        string Keyword,
        uint? Limit = null,
        int TimeoutMs = 20000);

    /// <summary>搜索我的对话。</summary>
    public static async Task<IReadOnlyList<Chat>> SearchMyChatsAsync(
        LingCatClient client,
        SearchMyChatsOptions options)
    {
        var request = new ProtoMethods.Search_My_Chats_Request
        {
            AccessToken = options.AccessToken,
            Keyword = options.Keyword,
        };

        if (options.Limit.HasValue) request.Limit = options.Limit.Value;

        var response = await client.InvokeAndDecodeAsync(
            Methods.Search_My_Chats_Request,
            request,
            ProtoMethods.Search_My_Chats_Response.Parser,
            options.TimeoutMs).ConfigureAwait(false);

        return response.Chats.Select(ProtoMapping.ToChat).ToArray();
    }

    public sealed record ResolveChatIdentifierOptions(
        string AccessToken,
        string Identifier,
        int TimeoutMs = 20000);

    /// <summary>把对话标识（如 unique）解析为 chat_id。</summary>
    public static async Task<string> ResolveChatIdentifierAsync(
        LingCatClient client,
        ResolveChatIdentifierOptions options)
    {
        var request = new ProtoMethods.Resolve_Chat_Identifier_Request
        {
            AccessToken = options.AccessToken,
            Identifier = options.Identifier,
        };

        var response = await client.InvokeAndDecodeAsync(
            Methods.Resolve_Chat_Identifier_Request,
            request,
            ProtoMethods.Resolve_Chat_Identifier_Response.Parser,
            options.TimeoutMs).ConfigureAwait(false);

        return response.ChatId;
    }
}
