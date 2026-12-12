package lingcat.client_protocol;

import java.util.ArrayList;
import java.util.List;

import lingcat.classes.Classes.INotification;
import lingcat.methods.Methods.List_Notifications_Request;
import lingcat.methods.Methods.List_Notifications_Response;
import lingcat.methods.Methods.Mark_Notifications_Read_Request;
import lingcat.methods.Methods.Mark_Notifications_Read_Response;
import lingcat.protocol.Methods;

public final class NotificationApi {
    public static final long DEFAULT_TIMEOUT_MS = 20_000L;

    private NotificationApi() {}

    public static final class NotificationItem {
        public final String id;
        public final String type;
        public final String title;
        public final String body;
        public final String chatId;
        public final Integer messageId;
        public final long createdAt;
        public final Long readAt;

        public NotificationItem(String id, String type, String title, String body, String chatId,
                                Integer messageId, long createdAt, Long readAt) {
            this.id = id;
            this.type = type;
            this.title = title;
            this.body = body;
            this.chatId = chatId;
            this.messageId = messageId;
            this.createdAt = createdAt;
            this.readAt = readAt;
        }

        public boolean isUnread() {
            return readAt == null;
        }
    }

    public static final class NotificationPage {
        public final List<NotificationItem> notifications;
        public final long unreadCount;

        public NotificationPage(List<NotificationItem> notifications, long unreadCount) {
            this.notifications = notifications;
            this.unreadCount = unreadCount;
        }
    }

    private static byte[] invokeData(LingCatClient client, int methodId, byte[] data, long timeoutMs)
            throws InterruptedException, java.util.concurrent.ExecutionException,
            java.util.concurrent.TimeoutException {
        long effective = timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS;
        return client.invoke(methodId, data, 0, effective)
                .get(effective, java.util.concurrent.TimeUnit.MILLISECONDS).data;
    }

    public static NotificationPage list(LingCatClient client, String accessToken, Integer limit, long timeoutMs)
            throws InterruptedException, java.util.concurrent.ExecutionException,
            java.util.concurrent.TimeoutException {
        List_Notifications_Request.Builder b = List_Notifications_Request.newBuilder()
                .setAccessToken(accessToken);
        if (limit != null) b.setLimit(limit);
        byte[] data = invokeData(client, Methods.List_Notifications_Request,
                b.build().toByteArray(), timeoutMs);
        List_Notifications_Response response = DecodeOrThrow.decode(List_Notifications_Response.parser(), data);
        List<NotificationItem> items = new ArrayList<>();
        for (INotification n : response.getNotificationsList()) {
            items.add(new NotificationItem(
                    n.getId(), n.getType(),
                    n.hasTitle() ? n.getTitle() : null,
                    n.hasBody() ? n.getBody() : null,
                    n.hasChatId() ? n.getChatId() : null,
                    n.hasMessageId() ? n.getMessageId() : null,
                    n.getCreatedAt(),
                    n.hasReadAt() ? n.getReadAt() : null
            ));
        }
        return new NotificationPage(items, response.getUnreadCount());
    }

    public static NotificationPage list(LingCatClient client, String accessToken, Integer limit)
            throws InterruptedException, java.util.concurrent.ExecutionException,
            java.util.concurrent.TimeoutException {
        return list(client, accessToken, limit, DEFAULT_TIMEOUT_MS);
    }

    public static long markRead(LingCatClient client, String accessToken, List<String> ids, boolean all, long timeoutMs)
            throws InterruptedException, java.util.concurrent.ExecutionException,
            java.util.concurrent.TimeoutException {
        Mark_Notifications_Read_Request.Builder b = Mark_Notifications_Read_Request.newBuilder()
                .setAccessToken(accessToken);
        if (ids != null) b.addAllIds(ids);
        b.setAll(all);
        byte[] data = invokeData(client, Methods.Mark_Notifications_Read_Request,
                b.build().toByteArray(), timeoutMs);
        return DecodeOrThrow.decode(Mark_Notifications_Read_Response.parser(), data).getUnreadCount();
    }

    public static long markRead(LingCatClient client, String accessToken, List<String> ids, boolean all)
            throws InterruptedException, java.util.concurrent.ExecutionException,
            java.util.concurrent.TimeoutException {
        return markRead(client, accessToken, ids, all, DEFAULT_TIMEOUT_MS);
    }
}
