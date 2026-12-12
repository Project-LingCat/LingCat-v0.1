package lingcat.client_protocol;

import lingcat.classes.Classes.IChatAdmin;
import lingcat.classes.Classes.IJoinChatRequest;
import lingcat.classes.Classes.IUser;
import lingcat.protocol.Methods;

import java.util.List;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeoutException;

/** 群组、成员与管理员 API。 */
public final class GroupApi {
    private GroupApi() {}

    public static class JoinChatResult {
        public final boolean pendingApproval;
        public JoinChatResult(boolean pendingApproval) {
            this.pendingApproval = pendingApproval;
        }
    }

    public static void addChatAdmin(LingCatClient client,
                                    String accessToken,
                                    String chatId,
                                    String targetUserId,
                                    String permissionsJson,
                                    long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        lingcat.methods.Methods.Add_Chat_Admin_Request.Builder b =
                lingcat.methods.Methods.Add_Chat_Admin_Request.newBuilder()
                        .setAccessToken(accessToken)
                        .setChatId(chatId)
                        .setTargetUserId(targetUserId);
        if (permissionsJson != null) b.setPermissions(permissionsJson);

        byte[] data = ChatApi.await(client, Methods.Add_Chat_Admin_Request,
                b.build().toByteArray(), timeoutMs).data;

        ChatApi.decode(lingcat.methods.Methods.Add_Chat_Admin_Response.parser(), data);
    }

    public static void addChatAdmin(LingCatClient client, String accessToken,
                                    String chatId, String targetUserId,
                                    String permissionsJson)
            throws InterruptedException, ExecutionException, TimeoutException {
        addChatAdmin(client, accessToken, chatId, targetUserId, permissionsJson, ChatApi.DEFAULT_TIMEOUT_MS);
    }

    /**
     * 修改管理员权限（仅群主或拥有 manage_admins 权限的管理员可操作）
     */
    public static void editChatAdminPermissions(LingCatClient client,
                                                String accessToken,
                                                String chatId,
                                                String targetUserId,
                                                String permissionsJson,
                                                long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        lingcat.methods.Methods.Edit_Chat_Admin_Permissions_Request req =
                lingcat.methods.Methods.Edit_Chat_Admin_Permissions_Request.newBuilder()
                        .setAccessToken(accessToken)
                        .setChatId(chatId)
                        .setTargetUserId(targetUserId)
                        .setPermissions(permissionsJson)
                        .build();

        byte[] data = ChatApi.await(client, Methods.Edit_Chat_Admin_Permissions_Request,
                req.toByteArray(), timeoutMs).data;

        ChatApi.decode(lingcat.methods.Methods.Edit_Chat_Admin_Permissions_Response.parser(), data);
    }

    public static void editChatAdminPermissions(LingCatClient client, String accessToken,
                                                String chatId, String targetUserId,
                                                String permissionsJson)
            throws InterruptedException, ExecutionException, TimeoutException {
        editChatAdminPermissions(client, accessToken, chatId, targetUserId,
                permissionsJson, ChatApi.DEFAULT_TIMEOUT_MS);
    }

    /**
     * 删除管理员
     */
    public static void removeChatAdmin(LingCatClient client,
                                       String accessToken,
                                       String chatId,
                                       String targetUserId,
                                       long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        lingcat.methods.Methods.Remove_Chat_Admin_Request req =
                lingcat.methods.Methods.Remove_Chat_Admin_Request.newBuilder()
                        .setAccessToken(accessToken)
                        .setChatId(chatId)
                        .setTargetUserId(targetUserId)
                        .build();

        byte[] data = ChatApi.await(client, Methods.Remove_Chat_Admin_Request,
                req.toByteArray(), timeoutMs).data;

        ChatApi.decode(lingcat.methods.Methods.Remove_Chat_Admin_Response.parser(), data);
    }

    public static void removeChatAdmin(LingCatClient client, String accessToken,
                                       String chatId, String targetUserId)
            throws InterruptedException, ExecutionException, TimeoutException {
        removeChatAdmin(client, accessToken, chatId, targetUserId, ChatApi.DEFAULT_TIMEOUT_MS);
    }

    // ============================================================
    //                      加入 / 移除成员
    // ============================================================

    /** 加入对话（群可能有申请验证问题） */
    public static JoinChatResult joinChat(LingCatClient client,
                                          String accessToken,
                                          String chatId,
                                          String answer,
                                          long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        lingcat.methods.Methods.Join_Chat_Request.Builder b =
                lingcat.methods.Methods.Join_Chat_Request.newBuilder()
                        .setAccessToken(accessToken)
                        .setChatId(chatId);
        if (answer != null) b.setAnswer(answer);

        byte[] data = ChatApi.await(client, Methods.Join_Chat_Request,
                b.build().toByteArray(), timeoutMs).data;

        lingcat.methods.Methods.Join_Chat_Response re =
                ChatApi.decode(lingcat.methods.Methods.Join_Chat_Response.parser(), data);

        boolean pending = re.getPendingApproval();
        return new JoinChatResult(pending);
    }

    public static JoinChatResult joinChat(LingCatClient client, String accessToken,
                                          String chatId, String answer)
            throws InterruptedException, ExecutionException, TimeoutException {
        return joinChat(client, accessToken, chatId, answer, ChatApi.DEFAULT_TIMEOUT_MS);
    }

    /** 列出待审批的入群申请（需要 approve 权限）。 */
    public static List<IJoinChatRequest> listJoinRequests(LingCatClient client,
                                                          String accessToken,
                                                          String chatId,
                                                          int limit,
                                                          long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        lingcat.methods.Methods.List_Join_Requests_Request req =
                lingcat.methods.Methods.List_Join_Requests_Request.newBuilder()
                        .setAccessToken(accessToken)
                        .setChatId(chatId)
                        .setLimit(limit)
                        .build();
        byte[] data = ChatApi.await(client, Methods.List_Join_Requests_Request,
                req.toByteArray(), timeoutMs).data;
        lingcat.methods.Methods.List_Join_Requests_Response re =
                ChatApi.decode(lingcat.methods.Methods.List_Join_Requests_Response.parser(), data);
        return re.getRequestsList();
    }

    public static List<IJoinChatRequest> listJoinRequests(LingCatClient client,
                                                          String accessToken,
                                                          String chatId)
            throws InterruptedException, ExecutionException, TimeoutException {
        return listJoinRequests(client, accessToken, chatId, 100, ChatApi.DEFAULT_TIMEOUT_MS);
    }

    /** 批准或拒绝一条入群申请。 */
    public static boolean reviewJoinRequest(LingCatClient client,
                                             String accessToken,
                                             String requestId,
                                             boolean approve,
                                             long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        lingcat.methods.Methods.Review_Join_Request_Request req =
                lingcat.methods.Methods.Review_Join_Request_Request.newBuilder()
                        .setAccessToken(accessToken)
                        .setRequestId(requestId)
                        .setApprove(approve)
                        .build();
        byte[] data = ChatApi.await(client, Methods.Review_Join_Request_Request,
                req.toByteArray(), timeoutMs).data;
        lingcat.methods.Methods.Review_Join_Request_Response re =
                ChatApi.decode(lingcat.methods.Methods.Review_Join_Request_Response.parser(), data);
        return re.getApproved();
    }

    public static boolean reviewJoinRequest(LingCatClient client,
                                             String accessToken,
                                             String requestId,
                                             boolean approve)
            throws InterruptedException, ExecutionException, TimeoutException {
        return reviewJoinRequest(client, accessToken, requestId, approve, ChatApi.DEFAULT_TIMEOUT_MS);
    }

    /** 移除群成员 */
    public static void removeChatMember(LingCatClient client,
                                        String accessToken,
                                        String chatId,
                                        String targetUserId,
                                        long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        lingcat.methods.Methods.Remove_Chat_Member_Request req =
                lingcat.methods.Methods.Remove_Chat_Member_Request.newBuilder()
                        .setAccessToken(accessToken)
                        .setChatId(chatId)
                        .setTargetUserId(targetUserId)
                        .build();

        byte[] data = ChatApi.await(client, Methods.Remove_Chat_Member_Request,
                req.toByteArray(), timeoutMs).data;

        ChatApi.decode(lingcat.methods.Methods.Remove_Chat_Member_Response.parser(), data);
    }

    public static void removeChatMember(LingCatClient client, String accessToken,
                                        String chatId, String targetUserId)
            throws InterruptedException, ExecutionException, TimeoutException {
        removeChatMember(client, accessToken, chatId, targetUserId, ChatApi.DEFAULT_TIMEOUT_MS);
    }

    // ============================================================
    //                      设置 / 资料
    // ============================================================

    /** 更新群设置（JSON 字符串，如 {"allow_join": true}） */
    public static void updateChatSettings(LingCatClient client,
                                          String accessToken,
                                          String chatId,
                                          String settingsJson,
                                          long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        lingcat.methods.Methods.Update_Chat_Settings_Request req =
                lingcat.methods.Methods.Update_Chat_Settings_Request.newBuilder()
                        .setAccessToken(accessToken)
                        .setChatId(chatId)
                        .setSettings(settingsJson)
                        .build();

        byte[] data = ChatApi.await(client, Methods.Update_Chat_Settings_Request,
                req.toByteArray(), timeoutMs).data;

        ChatApi.decode(lingcat.methods.Methods.Update_Chat_Settings_Response.parser(), data);
    }

    public static void updateChatSettings(LingCatClient client, String accessToken,
                                          String chatId, String settingsJson)
            throws InterruptedException, ExecutionException, TimeoutException {
        updateChatSettings(client, accessToken, chatId, settingsJson, ChatApi.DEFAULT_TIMEOUT_MS);
    }

    /** 更新群资料（头像 / 标题 / 描述 / unique；null 表示不修改） */
    public static void updateChatProfile(LingCatClient client,
                                         String accessToken,
                                         String chatId,
                                         String avatarFileHash,
                                         String title,
                                         String description,
                                         String unique,
                                         long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        lingcat.methods.Methods.Update_Chat_Profile_Request.Builder b =
                lingcat.methods.Methods.Update_Chat_Profile_Request.newBuilder()
                        .setAccessToken(accessToken)
                        .setChatId(chatId);
        if (avatarFileHash != null) b.setAvatarFileHash(avatarFileHash);
        if (title != null)          b.setTitle(title);
        if (description != null)    b.setDescription(description);
        if (unique != null)         b.setUnique(unique);

        byte[] data = ChatApi.await(client, Methods.Update_Chat_Profile_Request,
                b.build().toByteArray(), timeoutMs).data;

        ChatApi.decode(lingcat.methods.Methods.Update_Chat_Profile_Response.parser(), data);
    }

    public static void updateChatProfile(LingCatClient client, String accessToken,
                                         String chatId, String avatarFileHash,
                                         String title, String description, String unique)
            throws InterruptedException, ExecutionException, TimeoutException {
        updateChatProfile(client, accessToken, chatId, avatarFileHash,
                title, description, unique, ChatApi.DEFAULT_TIMEOUT_MS);
    }

    // ============================================================
    //                      查询
    // ============================================================

    /** 获取群管理员列表 */
    public static List<IChatAdmin> getChatAdmins(LingCatClient client,
                                                 String accessToken,
                                                 String chatId,
                                                 long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        lingcat.methods.Methods.Get_Chat_Admins_Request req =
                lingcat.methods.Methods.Get_Chat_Admins_Request.newBuilder()
                        .setAccessToken(accessToken)
                        .setChatId(chatId)
                        .build();

        byte[] data = ChatApi.await(client, Methods.Get_Chat_Admins_Request,
                req.toByteArray(), timeoutMs).data;

        return ChatApi.decode(lingcat.methods.Methods.Get_Chat_Admins_Response.parser(), data)
                .getAdminsList();
    }

    public static List<IChatAdmin> getChatAdmins(LingCatClient client,
                                                 String accessToken, String chatId)
            throws InterruptedException, ExecutionException, TimeoutException {
        return getChatAdmins(client, accessToken, chatId, ChatApi.DEFAULT_TIMEOUT_MS);
    }

    /** 获取群成员列表 */
    public static List<IUser> getChatMembers(LingCatClient client,
                                             String accessToken,
                                             String chatId,
                                             long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        lingcat.methods.Methods.Get_Chat_Members_Request req =
                lingcat.methods.Methods.Get_Chat_Members_Request.newBuilder()
                        .setAccessToken(accessToken)
                        .setChatId(chatId)
                        .build();

        byte[] data = ChatApi.await(client, Methods.Get_Chat_Members_Request,
                req.toByteArray(), timeoutMs).data;

        return ChatApi.decode(lingcat.methods.Methods.Get_Chat_Members_Response.parser(), data)
                .getMembersList();
    }

    public static List<IUser> getChatMembers(LingCatClient client,
                                             String accessToken, String chatId)
            throws InterruptedException, ExecutionException, TimeoutException {
        return getChatMembers(client, accessToken, chatId, ChatApi.DEFAULT_TIMEOUT_MS);
    }

    /** 创建 / 获取私聊 chat_id */
    public static String createGroup(LingCatClient client,
                                     String accessToken,
                                     String title,
                                     String unique,
                                     long timeoutMs)
            throws InterruptedException, ExecutionException, TimeoutException {
        lingcat.methods.Methods.Create_Group_Request.Builder b =
                lingcat.methods.Methods.Create_Group_Request.newBuilder()
                        .setAccessToken(accessToken)
                        .setTitle(title);
        if (unique != null) b.setUnique(unique);

        byte[] data = ChatApi.await(client, Methods.Create_Group_Request,
                b.build().toByteArray(), timeoutMs).data;

        return ChatApi.decode(lingcat.methods.Methods.Create_Group_Response.parser(), data)
                .getChatId();
    }

    public static String createGroup(LingCatClient client, String accessToken,
                                     String title, String unique)
            throws InterruptedException, ExecutionException, TimeoutException {
        return createGroup(client, accessToken, title, unique, ChatApi.DEFAULT_TIMEOUT_MS);
    }
}
