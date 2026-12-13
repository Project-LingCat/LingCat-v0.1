package lingcat.client_protocol;

import lingcat.classes.Classes.IMessage;
import lingcat.protocol.Methods;
import lingcat.methods.Methods.Recall_Chat_Message_Request;
import lingcat.methods.Methods.Recall_Chat_Message_Response;

import java.util.List;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeoutException;

/** 消息发送、分页与编辑 API。 */
public final class MessageApi {
    private MessageApi() {}

    /** 消息分页结果 */
    public static class ChatMessagesPage {
        public final List<IMessage> messages;
        public final boolean hasMore;
        public final Integer nextCursor;

        public ChatMessagesPage(List<IMessage> messages, boolean hasMore, Integer nextCursor) {
            this.messages = messages;
            this.hasMore = hasMore;
            this.nextCursor = nextCursor;
        }
    }

    public static void recallChatMessage(LingCatClient client, String accessToken,
                                         String chatId, int messageId, long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        Recall_Chat_Message_Request req = Recall_Chat_Message_Request.newBuilder()
                .setAccessToken(accessToken)
                .setChatId(chatId)
                .setMessageId(messageId)
                .build();
        byte[] data = ChatApi.await(client, Methods.Recall_Chat_Message_Request,
                req.toByteArray(), timeoutMs).data;
        ChatApi.decode(Recall_Chat_Message_Response.parser(), data);
    }

    public static void recallChatMessage(LingCatClient client, String accessToken,
                                         String chatId, int messageId)
            throws InterruptedException, ExecutionException, TimeoutException {
        recallChatMessage(client, accessToken, chatId, messageId, ChatApi.DEFAULT_TIMEOUT_MS);
    }

    public static List<IMessage> getChatMessages(LingCatClient client,
                                                 String accessToken,
                                                 String chatId,
                                                 Integer before,
                                                 Integer after,
                                                 Integer limit,
                                                 long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        return getChatMessagesPage(client, accessToken, chatId, before, after, limit, timeoutMs).messages;
    }

    /** 搜索当前用户可见的消息；chatId 为 null 时跨会话搜索。 */
    public static ChatMessagesPage searchChatMessagesPage(LingCatClient client,
                                                           String accessToken,
                                                           String chatId,
                                                           String query,
                                                           Integer limit,
                                                           Integer offset,
                                                           long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        lingcat.methods.Methods.Search_Chat_Messages_Request.Builder b =
                lingcat.methods.Methods.Search_Chat_Messages_Request.newBuilder()
                        .setAccessToken(accessToken)
                        .setQuery(query);
        if (chatId != null) b.setChatId(chatId);
        if (limit != null) b.setLimit(limit);
        if (offset != null) b.setOffset(offset);
        byte[] data = ChatApi.await(client, Methods.Search_Chat_Messages_Request,
                b.build().toByteArray(), timeoutMs).data;
        lingcat.methods.Methods.Search_Chat_Messages_Response re =
                ChatApi.decode(lingcat.methods.Methods.Search_Chat_Messages_Response.parser(), data);
        return new ChatMessagesPage(re.getMessagesList(), re.getHasMore(), null);
    }

    public static ChatMessagesPage searchChatMessagesPage(LingCatClient client, String accessToken,
                                                           String chatId, String query,
                                                           Integer limit, Integer offset)
            throws InterruptedException, ExecutionException, TimeoutException {
        return searchChatMessagesPage(client, accessToken, chatId, query, limit, offset, ChatApi.DEFAULT_TIMEOUT_MS);
    }

    public static List<IMessage> searchChatMessages(LingCatClient client, String accessToken,
                                                     String chatId, String query,
                                                     Integer limit, Integer offset,
                                                     long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        return searchChatMessagesPage(client, accessToken, chatId, query, limit, offset, timeoutMs).messages;
    }

    public static List<IMessage> searchChatMessages(LingCatClient client, String accessToken,
                                                     String chatId, String query,
                                                     Integer limit, Integer offset)
            throws InterruptedException, ExecutionException, TimeoutException {
        return searchChatMessages(client, accessToken, chatId, query, limit, offset, ChatApi.DEFAULT_TIMEOUT_MS);
    }

    /** 拉取一页消息和历史游标 */
    public static ChatMessagesPage getChatMessagesPage(LingCatClient client,
                                                       String accessToken,
                                                       String chatId,
                                                       Integer before,
                                                       Integer after,
                                                       Integer limit,
                                                       long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        lingcat.methods.Methods.Get_Chat_Messages_Request.Builder b =
                lingcat.methods.Methods.Get_Chat_Messages_Request.newBuilder()
                        .setAccessToken(accessToken)
                        .setChatId(chatId);
        if (before != null) b.setBefore(before);
        if (after != null)  b.setAfter(after);
        if (limit != null)  b.setLimit(limit);

        byte[] data = ChatApi.await(client, Methods.Get_Chat_Messages_Request,
                b.build().toByteArray(), timeoutMs).data;

        lingcat.methods.Methods.Get_Chat_Messages_Response response =
                ChatApi.decode(lingcat.methods.Methods.Get_Chat_Messages_Response.parser(), data);
        return new ChatMessagesPage(
                response.getMessagesList(),
                response.getHasMore(),
                response.hasNextCursor() ? response.getNextCursor() : null);
    }

    public static ChatMessagesPage getChatMessagesPage(LingCatClient client,
                                                       String accessToken,
                                                       String chatId,
                                                       Integer before,
                                                       Integer after,
                                                       Integer limit)
            throws InterruptedException, ExecutionException, TimeoutException {
        return getChatMessagesPage(client, accessToken, chatId, before, after, limit, ChatApi.DEFAULT_TIMEOUT_MS);
    }

    public static List<IMessage> getChatMessages(LingCatClient client,
                                                 String accessToken,
                                                 String chatId,
                                                 Integer before,
                                                 Integer after,
                                                 Integer limit)
            throws InterruptedException, ExecutionException, TimeoutException {
        return getChatMessages(client, accessToken, chatId, before, after, limit, ChatApi.DEFAULT_TIMEOUT_MS);
    }

    /** 发送消息，返回服务端分配的消息 ID */
    public static int sendChatMessage(LingCatClient client,
                                      String accessToken,
                                      String chatId,
                                      String text,
                                      List<lingcat.classes.Classes.IMessageEntity> entities,
                                      long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        return sendChatMessage(client, accessToken, chatId, text, entities, null, timeoutMs);
    }

    public static int sendChatMessage(LingCatClient client,
                                      String accessToken,
                                      String chatId,
                                      String text,
                                      List<lingcat.classes.Classes.IMessageEntity> entities,
                                      String clientMessageId,
                                      long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        lingcat.methods.Methods.Send_Chat_Message_Request.Builder b =
                lingcat.methods.Methods.Send_Chat_Message_Request.newBuilder()
                        .setAccessToken(accessToken)
                        .setChatId(chatId)
                        .setText(text);
        if (entities != null) {
            for (lingcat.classes.Classes.IMessageEntity e : entities) {
                b.addEntities(e);
            }
        }
        if (clientMessageId != null && !clientMessageId.isEmpty()) {
            b.setClientMessageId(clientMessageId);
        }

        byte[] data = ChatApi.await(client, Methods.Send_Chat_Message_Request,
                b.build().toByteArray(), timeoutMs).data;

        return ChatApi.decode(lingcat.methods.Methods.Send_Chat_Message_Response.parser(), data).getId();
    }

    public static int sendChatMessage(LingCatClient client, String accessToken,
                                      String chatId, String text,
                                      List<lingcat.classes.Classes.IMessageEntity> entities)
            throws InterruptedException, ExecutionException, TimeoutException {
        return sendChatMessage(client, accessToken, chatId, text, entities, null, ChatApi.DEFAULT_TIMEOUT_MS);
    }

    public static int sendChatMessage(LingCatClient client, String accessToken,
                                      String chatId, String text,
                                      List<lingcat.classes.Classes.IMessageEntity> entities,
                                      String clientMessageId)
            throws InterruptedException, ExecutionException, TimeoutException {
        return sendChatMessage(client, accessToken, chatId, text, entities, clientMessageId, ChatApi.DEFAULT_TIMEOUT_MS);
    }

    /** 编辑消息 */
    public static void editChatMessage(LingCatClient client,
                                       String accessToken,
                                       String chatId,
                                       int messageId,
                                       String text,
                                       List<lingcat.classes.Classes.IMessageEntity> entities,
                                       long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        lingcat.methods.Methods.Edit_Chat_Message_Request.Builder b =
                lingcat.methods.Methods.Edit_Chat_Message_Request.newBuilder()
                        .setAccessToken(accessToken)
                        .setChatId(chatId)
                        .setMessageId(messageId)
                        .setText(text);
        if (entities != null) {
            for (lingcat.classes.Classes.IMessageEntity e : entities) {
                b.addEntities(e);
            }
        }

        byte[] data = ChatApi.await(client, Methods.Edit_Chat_Message_Request,
                b.build().toByteArray(), timeoutMs).data;

        ChatApi.decode(lingcat.methods.Methods.Edit_Chat_Message_Response.parser(), data);
    }

    public static void editChatMessage(LingCatClient client, String accessToken,
                                       String chatId, int messageId, String text,
                                       List<lingcat.classes.Classes.IMessageEntity> entities)
            throws InterruptedException, ExecutionException, TimeoutException {
        editChatMessage(client, accessToken, chatId, messageId, text, entities, ChatApi.DEFAULT_TIMEOUT_MS);
    }

}
