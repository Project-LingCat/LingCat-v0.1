package lingcat.client_protocol;

import com.google.protobuf.Parser;

import lingcat.classes.Classes.IChat;
import lingcat.protocol.Methods;
import lingcat.protocol.Package;

import java.util.List;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/** 会话列表、信息、收藏与已读 API。 */
public final class ChatApi {

    public static final long DEFAULT_TIMEOUT_MS = 30_000L;

    private ChatApi() {}

    static Package await(LingCatClient client, int methodId,
                         byte[] data, long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        long effective = timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS;
        return client.invoke(methodId, data, 0, effective)
                .get(effective, TimeUnit.MILLISECONDS);
    }

    static <T> T decode(Parser<T> parser, byte[] data) {
        return DecodeOrThrow.decode(parser, data);
    }

    public static String getOrCreatePrivateChat(LingCatClient client,
                                                String accessToken,
                                                String targetUserId,
                                                long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        lingcat.methods.Methods.Get_Or_Create_Private_Chat_Request req =
                lingcat.methods.Methods.Get_Or_Create_Private_Chat_Request.newBuilder()
                        .setAccessToken(accessToken)
                        .setTargetUserId(targetUserId)
                        .build();

        byte[] data = await(client, Methods.Get_Or_Create_Private_Chat_Request,
                req.toByteArray(), timeoutMs).data;

        return decode(lingcat.methods.Methods.Get_Or_Create_Private_Chat_Response.parser(), data)
                .getChatId();
    }

    public static String getOrCreatePrivateChat(LingCatClient client,
                                                String accessToken, String targetUserId)
            throws InterruptedException, ExecutionException, TimeoutException {
        return getOrCreatePrivateChat(client, accessToken, targetUserId, DEFAULT_TIMEOUT_MS);
    }

    /** 从私聊中获取另一个用户的 ID（自己给自己 = 已保存消息，返回自己 ID） */
    public static String getAnotherUserFromPrivateChat(LingCatClient client,
                                                       String accessToken,
                                                       String targetChatId,
                                                       long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        lingcat.methods.Methods.Get_Another_User_From_Private_Chat_Request req =
                lingcat.methods.Methods.Get_Another_User_From_Private_Chat_Request.newBuilder()
                        .setAccessToken(accessToken)
                        .setTargetChatId(targetChatId)
                        .build();

        byte[] data = await(client, Methods.Get_Another_User_From_Private_Chat_Request,
                req.toByteArray(), timeoutMs).data;

        return decode(
                lingcat.methods.Methods.Get_Another_User_From_Private_Chat_Response.parser(), data)
                .getUserId();
    }

    public static String getAnotherUserFromPrivateChat(LingCatClient client,
                                                       String accessToken, String targetChatId)
            throws InterruptedException, ExecutionException, TimeoutException {
        return getAnotherUserFromPrivateChat(client, accessToken, targetChatId, DEFAULT_TIMEOUT_MS);
    }

    /** 查询对话信息 */
    public static IChat queryChatInfo(LingCatClient client,
                                      String accessToken,
                                      String chatId,
                                      long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        lingcat.methods.Methods.Query_Chat_Info_Request req =
                lingcat.methods.Methods.Query_Chat_Info_Request.newBuilder()
                        .setAccessToken(accessToken)
                        .setChatId(chatId)
                        .build();

        byte[] data = await(client, Methods.Query_Chat_Info_Request,
                req.toByteArray(), timeoutMs).data;

        return decode(lingcat.methods.Methods.Query_Chat_Info_Response.parser(), data)
                .getInfo();
    }

    public static IChat queryChatInfo(LingCatClient client,
                                      String accessToken, String chatId)
            throws InterruptedException, ExecutionException, TimeoutException {
        return queryChatInfo(client, accessToken, chatId, DEFAULT_TIMEOUT_MS);
    }

    // ============================================================
    //                      消息
    // ============================================================

    public static void markChatRead(LingCatClient client, String accessToken,
                                    String chatId, int messageId, long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        Mark_Chat_Read_Request req = Mark_Chat_Read_Request.newBuilder()
                .setAccessToken(accessToken)
                .setChatId(chatId)
                .setMessageId(messageId)
                .build();
        byte[] data = await(client, Methods.Mark_Chat_Read_Request,
                req.toByteArray(), timeoutMs).data;
        decode(Mark_Chat_Read_Response.parser(), data);
    }

    public static void markChatRead(LingCatClient client, String accessToken,
                                    String chatId, int messageId)
            throws InterruptedException, ExecutionException, TimeoutException {
        markChatRead(client, accessToken, chatId, messageId, DEFAULT_TIMEOUT_MS);
    }

    /** 拉取对话消息（before / after / limit 均可选，null 表示不填） */
    public static List<IChat> getMyChats(LingCatClient client,
                                         String accessToken,
                                         Integer limit,
                                         Integer offset,
                                         long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        lingcat.methods.Methods.Get_My_Chats_Request.Builder b =
                lingcat.methods.Methods.Get_My_Chats_Request.newBuilder()
                        .setAccessToken(accessToken);
        if (limit != null)  b.setLimit(limit);
        if (offset != null) b.setOffset(offset);

        byte[] data = await(client, Methods.Get_My_Chats_Request,
                b.build().toByteArray(), timeoutMs).data;

        return decode(lingcat.methods.Methods.Get_My_Chats_Response.parser(), data)
                .getChatsList();
    }

    public static List<IChat> getMyChats(LingCatClient client, String accessToken,
                                         Integer limit, Integer offset)
            throws InterruptedException, ExecutionException, TimeoutException {
        return getMyChats(client, accessToken, limit, offset, DEFAULT_TIMEOUT_MS);
    }

    /** 设置对话收藏状态 */
    public static void setChatFavourited(LingCatClient client,
                                         String accessToken,
                                         String chatId,
                                         boolean favourited,
                                         long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        lingcat.methods.Methods.Set_Chat_Favourited_Request req =
                lingcat.methods.Methods.Set_Chat_Favourited_Request.newBuilder()
                        .setAccessToken(accessToken)
                        .setChatId(chatId)
                        .setFavourited(favourited)
                        .build();

        byte[] data = await(client, Methods.Set_Chat_Favourited_Request,
                req.toByteArray(), timeoutMs).data;

        decode(lingcat.methods.Methods.Set_Chat_Favourited_Response.parser(), data);
    }

    public static void setChatFavourited(LingCatClient client, String accessToken,
                                         String chatId, boolean favourited)
            throws InterruptedException, ExecutionException, TimeoutException {
        setChatFavourited(client, accessToken, chatId, favourited, DEFAULT_TIMEOUT_MS);
    }

    /** 获取我的收藏对话 */
    public static List<IChat> getMyFavouriteChats(LingCatClient client,
                                                  String accessToken,
                                                  Integer limit,
                                                  Integer offset,
                                                  long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        lingcat.methods.Methods.Get_My_Favourite_Chats_Request.Builder b =
                lingcat.methods.Methods.Get_My_Favourite_Chats_Request.newBuilder()
                        .setAccessToken(accessToken);
        if (limit != null)  b.setLimit(limit);
        if (offset != null) b.setOffset(offset);

        byte[] data = await(client, Methods.Get_My_Favourite_Chats_Request,
                b.build().toByteArray(), timeoutMs).data;

        return decode(lingcat.methods.Methods.Get_My_Favourite_Chats_Response.parser(), data)
                .getChatsList();
    }

    public static List<IChat> getMyFavouriteChats(LingCatClient client, String accessToken,
                                                  Integer limit, Integer offset)
            throws InterruptedException, ExecutionException, TimeoutException {
        return getMyFavouriteChats(client, accessToken, limit, offset, DEFAULT_TIMEOUT_MS);
    }

    /** 搜索我的对话 */
    public static List<IChat> searchMyChats(LingCatClient client,
                                            String accessToken,
                                            String keyword,
                                            Integer limit,
                                            long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        lingcat.methods.Methods.Search_My_Chats_Request.Builder b =
                lingcat.methods.Methods.Search_My_Chats_Request.newBuilder()
                        .setAccessToken(accessToken)
                        .setKeyword(keyword);
        if (limit != null) b.setLimit(limit);

        byte[] data = await(client, Methods.Search_My_Chats_Request,
                b.build().toByteArray(), timeoutMs).data;

        return decode(lingcat.methods.Methods.Search_My_Chats_Response.parser(), data)
                .getChatsList();
    }

    public static List<IChat> searchMyChats(LingCatClient client, String accessToken,
                                            String keyword, Integer limit)
            throws InterruptedException, ExecutionException, TimeoutException {
        return searchMyChats(client, accessToken, keyword, limit, DEFAULT_TIMEOUT_MS);
    }

    // ============================================================
    //                      解析标识符
    // ============================================================

    /** 通过 identifier（@unique 等）解析 chat_id */
    public static String resolveChatIdentifier(LingCatClient client,
                                               String accessToken,
                                               String identifier,
                                               long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        lingcat.methods.Methods.Resolve_Chat_Identifier_Request req =
                lingcat.methods.Methods.Resolve_Chat_Identifier_Request.newBuilder()
                        .setAccessToken(accessToken)
                        .setIdentifier(identifier)
                        .build();

        byte[] data = await(client, Methods.Resolve_Chat_Identifier_Request,
                req.toByteArray(), timeoutMs).data;

        return decode(lingcat.methods.Methods.Resolve_Chat_Identifier_Response.parser(), data)
                .getChatId();
    }

    public static String resolveChatIdentifier(LingCatClient client,
                                               String accessToken, String identifier)
            throws InterruptedException, ExecutionException, TimeoutException {
        return resolveChatIdentifier(client, accessToken, identifier, DEFAULT_TIMEOUT_MS);
    }

}
