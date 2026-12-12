using Aprillz.MewUI;
using Aprillz.MewUI.Controls;
using LingCat.ClientProtocol.Client;
using LingCat_Desktop.Services;
using MewUI.Material.Controls;

namespace LingCat_Desktop.Ui.Components;

internal static class NotificationDialog
{
    public static void Open(Window owner, AuthSession auth, Action<uint> onUnreadChanged, Action<string>? openChat = null)
    {
        var dialog = new ProfileDialog("通知");
        var unread = 0u;

        void Load() => dialog.Run("正在加载通知…", "加载通知失败",
            () => NotificationApi.ListAsync(auth.Client,
                new NotificationApi.ListNotificationsOptions(auth.Stored.Token, 100)),
            page =>
            {
                unread = page.UnreadCount;
                onUnreadChanged(unread);
                dialog.Clear();
                if (page.Notifications.Count == 0)
                {
                    dialog.Add(ProfileDialog.Text("暂无通知", 13, UiTheme.TextMuted));
                    dialog.SetStatus(string.Empty);
                    return;
                }
                foreach (var item in page.Notifications)
                {
                    dialog.Add(BuildRow(item, () =>
                    {
                        if (item.ChatId is not { } chatId) return;
                        dialog.Window.Close();
                        Application.Current?.Dispatcher?.BeginInvoke(() =>
                        {
                            if (item.Type == "join_request") JoinRequestsDialog.Open(owner, auth, chatId);
                            else if (item.Type == "join_result") openChat?.Invoke(chatId);
                        });
                    }));
                    dialog.Add(UiFactory.DividerLine(false).Margin(0, 2, 0, 2));
                }
                dialog.SetStatus(unread > 0 ? $"{unread} 条未读" : "全部已读");
            });

        dialog.Action("全部已读", "ic_notifications.svg", () => dialog.Run(
            "正在标记…", "标记通知失败",
            () => NotificationApi.MarkReadAsync(auth.Client,
                new NotificationApi.MarkNotificationsReadOptions(auth.Stored.Token, All: true)),
            count =>
            {
                unread = count;
                onUnreadChanged(count);
                Load();
            }));
        dialog.Action("刷新", "ic_arrow_downward.svg", Load);
        dialog.Window.Closed += () => onUnreadChanged(unread);
        dialog.Show(owner, Load);
    }

    private static UIElement BuildRow(NotificationApi.NotificationItem item, Action onClick)
    {
        var title = new StackPanel { Orientation = Orientation.Horizontal }.Spacing(6);
        if (item.IsUnread)
            title.Add(new Label().Text("●").FontSize(9).Foreground(UiTheme.Accent));
        title.Add(new Label()
            .Text(item.Title ?? "通知")
            .FontSize(13)
            .Bold()
            .TextTrimming(TextTrimming.CharacterEllipsis));

        var body = new Label()
            .Text(item.Body ?? string.Empty)
            .FontSize(11)
            .Foreground(UiTheme.TextSecondary)
            .TextWrapping(TextWrapping.Wrap);

        var time = new Label()
            .Text(DateTimeOffset.FromUnixTimeMilliseconds((long)item.CreatedAt).ToLocalTime().ToString("yyyy-MM-dd HH:mm"))
            .FontSize(10)
            .Foreground(UiTheme.TextMuted);

        var content = new StackPanel().Spacing(3).Padding(8, 6).Children(title, body, time);
        if (item.ChatId is null) return content;
        return new TextButton { Content = content }.Padding(0).OnClick(onClick);
    }
}
