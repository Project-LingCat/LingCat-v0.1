using System.Text.Json;
using Aprillz.MewUI;
using LingCat.ClientProtocol.Client;
using LingCat_Desktop.Services;

namespace LingCat_Desktop.Ui.Components;

internal static class ChatProfileDialog
{
    public static void Show(Window owner, AuthSession auth, ChatSummary summary, Action<Chat> openChat,
        Action<bool> favouriteChanged, Action<User> profileChanged)
    {
        var dialog = new ProfileDialog("对话资料");
        var token = auth.Stored.Token;
        Chat? selectedChat = null;

        void SelectChat(Chat chat)
        {
            selectedChat = chat;
            dialog.Window.Close();
        }

        void Render(Chat chat)
        {
            dialog.Clear();
            var remark = chat.Type == "private" ? auth.Profiles.GetRemark(chat.PeerUserId ?? summary.PeerUserId) : null;
            var name = string.IsNullOrWhiteSpace(chat.Title) ? chat.ChatUnique ?? chat.Id : chat.Title;
            var avatar = new UserAvatar(chat.AvatarFileHash, auth, 64);
            dialog.Header(avatar, remark ?? name, remark is null ? null : name);
            dialog.Field("对话 ID", chat.Id, "ic_info.svg");
            dialog.Field("对话类型", chat.Type == "group" ? "群组" : "私聊", "ic_person.svg", copy: false);
            dialog.Field("对话标识符", chat.ChatUnique, "ic_info.svg");
            dialog.Field("简介", chat.Description, "ic_description.svg");
            if (chat.Type == "private")
            {
                dialog.Action("用户资料", "ic_person.svg", () => dialog.Run("正在查找用户…", "加载用户资料失败", () =>
                    string.IsNullOrWhiteSpace(chat.PeerUserId)
                        ? ChatApi.GetAnotherUserFromPrivateChatAsync(auth.Client, new(token, chat.Id))
                        : Task.FromResult(chat.PeerUserId),
                    id => UserProfileDialog.Show(dialog.Window, auth, id, SelectChat, profileChanged)));
            }

            if (chat.Type == "group")
            {
                bool approval = false;
                try
                {
                    using var document = JsonDocument.Parse(chat.Settings);
                    approval = document.RootElement.TryGetProperty("join_approval", out var value) && value.ValueKind == JsonValueKind.True;
                }
                catch { }
                dialog.Action(approval ? "关闭入群审批" : "开启入群审批", "ic_person.svg", () =>
                    dialog.Run("正在更新入群设置…", "更新入群设置失败", async () =>
                    {
                        var settings = new Dictionary<string, object?>();
                        try
                        {
                            using var document = JsonDocument.Parse(chat.Settings);
                            foreach (var property in document.RootElement.EnumerateObject())
                                settings[property.Name] = property.Value.Clone();
                        }
                        catch { }
                        settings["join_approval"] = !approval;
                        if (!approval) settings["allow_join"] = true;
                        await GroupApi.UpdateChatSettingsAsync(auth.Client,
                            new(auth.Stored.Token, chat.Id, settings)).ConfigureAwait(false);
                        return !approval;
                    }, enabled =>
                    {
                        var nextSettings = SetBooleanSetting(chat.Settings, "join_approval", enabled);
                        if (enabled) nextSettings = SetBooleanSetting(nextSettings, "allow_join", true);
                        Render(chat with { Settings = nextSettings });
                        dialog.SetStatus(enabled ? "已开启入群审批" : "已关闭入群审批");
                    }));
                dialog.Action("入群申请", "ic_notifications.svg", () => JoinRequestsDialog.Open(dialog.Window, auth, chat.Id));
            }

            bool favourited = chat.Favourited ?? summary.IsFavourite;
            dialog.Action(favourited ? "取消收藏" : "收藏对话", "ic_favourited.svg", () =>
                dialog.Run("正在更新收藏…", "更新收藏失败", async () =>
                {
                    await ChatApi.SetChatFavouritedAsync(auth.Client, new(token, chat.Id, !favourited)).ConfigureAwait(false);
                    return !favourited;
                }, saved =>
                {
                    favouriteChanged(saved);
                    Render(chat with { Favourited = saved });
                    dialog.SetStatus(saved ? "已收藏对话" : "已取消收藏");
                }));
            dialog.Action("打开对话", "ic_chats.svg", () => SelectChat(chat));
        }

        dialog.Show(owner, () => dialog.Run("正在加载对话资料…", "加载对话资料失败",
            () => ChatApi.QueryChatInfoAsync(auth.Client, new(token, summary.Id)), Render));

        if (selectedChat is not null) openChat(selectedChat);
    }

    private static string SetBooleanSetting(string settings, string name, bool value)
    {
        var output = new System.Text.StringBuilder("{");
        bool first = true;
        bool found = false;
        try
        {
            using var document = JsonDocument.Parse(settings);
            foreach (var property in document.RootElement.EnumerateObject())
            {
                if (!first) output.Append(',');
                first = false;
                found |= property.Name == name;
                output.Append('"').Append(property.Name).Append("\":");
                output.Append(property.Name == name ? (value ? "true" : "false") : property.Value.GetRawText());
            }
        }
        catch { }
        if (!found)
        {
            if (!first) output.Append(',');
            output.Append('"').Append(name).Append("\":").Append(value ? "true" : "false");
        }
        output.Append('}');
        return output.ToString();
    }

}
