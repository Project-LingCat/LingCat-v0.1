using Aprillz.MewUI;
using LingCat.ClientProtocol.Client;
using Aprillz.MewUI.Controls;
using LingCat_Desktop.Services;
using MewUI.Material.Controls;
using MewUI.Material.Themes;

namespace LingCat_Desktop.Ui.Components;

/// <summary>
/// 账号管理对话框内容：当前账号、切换已保存账号、登录其他账号、退出登录。
/// </summary>
internal sealed class AccountPanelView
{
    private readonly ErrorMessage _error = new();
    private readonly StackPanel _deviceList = new() { Spacing = 4 };

    public AccountPanelView(AuthSession auth, string? error = null)
    {
        var sessions = SessionStore.Instance.ListSessions();
        var list = new StackPanel()
            .Spacing(4);

        foreach (var session in sessions)
        {
            list.Add(BuildSessionRow(session, session.Key == auth.Stored.Key));
        }

        var children = new List<Element>
        {
            BuildCurrentUser(auth),
            new TextButton().Content("个人资料").OnClick(() => ProfileRequested?.Invoke()),
            UiFactory.DividerLine(false).Margin(0, 10, 0, 10),
            _error,
        };

        SetError(error);

        children.Add(new Label()
            .Text("账号")
            .FontSize(11)
            .Bold()
            .Foreground(UiTheme.TextMuted)
            .Margin(4, 0, 0, 4));
        children.Add(list);
        children.Add(UiFactory.DividerLine(false).Margin(0, 10, 0, 10));
        children.Add(new Label()
            .Text("登录设备")
            .FontSize(11)
            .Bold()
            .Foreground(UiTheme.TextMuted)
            .Margin(4, 0, 0, 4));
        children.Add(_deviceList);
        children.Add(UiFactory.DividerLine(false).Margin(0, 10, 0, 6));
        children.Add(new FilledTonalButton().Content("登录其他账号").OnClick(() => AddAccountRequested?.Invoke()));
        children.Add(new OutlinedButton().Content("退出登录").OnClick(() => LogoutRequested?.Invoke()));

        _ = LoadDevicesAsync(auth);

        Root = new MaterialSurface
        {
            Variant = MaterialSurfaceVariant.Dialog,
            CornerRadius = 0,
            Padding = new Thickness(16),
            Content = new ScrollViewer()
                .VerticalScroll(ScrollMode.Auto)
                .HorizontalScroll(ScrollMode.Disabled)
                .Content(new StackPanel().Spacing(6).Children(children.ToArray())),
        };
    }

    public MaterialSurface Root { get; }

    private async Task LoadDevicesAsync(AuthSession auth)
    {
        try
        {
            var sessions = await UserApi.ListSessionsAsync(auth.Client,
                new UserApi.ListSessionsOptions(auth.Stored.Token)).ConfigureAwait(false);
            UiThread.Post(() =>
            {
                _deviceList.Clear();
                if (sessions.Count == 0)
                {
                    _deviceList.Add(new Label().Text("暂无登录设备").FontSize(10));
                    return;
                }
                foreach (var session in sessions)
                    _deviceList.Add(BuildDeviceRow(auth, session));
            });
        }
        catch (Exception ex)
        {
            UiThread.Post(() =>
            {
                _deviceList.Clear();
                _deviceList.Add(new Label().Text("加载登录设备失败").FontSize(10));
            });
            Console.Error.WriteLine($"[设备] 加载失败：{ex.Message}");
        }
    }

    private async Task RevokeDeviceAsync(AuthSession auth, string sessionId)
    {
        try
        {
            await UserApi.RevokeSessionAsync(auth.Client,
                new UserApi.RevokeSessionOptions(auth.Stored.Token, sessionId)).ConfigureAwait(false);
            await LoadDevicesAsync(auth).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            UiThread.Post(() => _deviceList.Add(new Label().Text("下线设备失败").FontSize(10)));
            Console.Error.WriteLine($"[设备] 下线失败：{ex.Message}");
        }
    }

    private Element BuildDeviceRow(AuthSession auth, UserApi.SessionInfo session)
    {
        var name = string.IsNullOrWhiteSpace(session.DeviceName)
            ? (string.IsNullOrWhiteSpace(session.DeviceId) ? session.SessionId : session.DeviceId)
            : session.DeviceName;
        var title = new Label()
            .Text(name)
            .FontSize(12)
            .Bold()
            .TextTrimming(TextTrimming.CharacterEllipsis);
        var subtitle = new Label()
            .Text($"最近活跃：{FormatDeviceTime(session.LastSeenAt)}{(session.Current ? " · 当前设备" : "")}")
            .FontSize(10)
            .Foreground(UiTheme.TextMuted);
        var content = new Grid()
            .Columns("*,Auto")
            .Children(new StackPanel()
                .Spacing(1)
                .VerticalAlignment(VerticalAlignment.Center)
                .Children(title, subtitle)
                .GridPosition(0, 0));

        if (!session.Current)
        {
            var button = new TextButton().Content("下线");
            button.Click += () => _ = RevokeDeviceAsync(auth, session.SessionId);
            content.Add(button.GridPosition(0, 1));
        }
        return content.Padding(8, 7);
    }

    private static string FormatDeviceTime(ulong time)
    {
        if (time == 0) return "—";
        return DateTimeOffset.FromUnixTimeMilliseconds((long)time).LocalDateTime.ToString("yyyy-MM-dd HH:mm");
    }

    public event Action<StoredSession>? SwitchRequested;

    public event Action? AddAccountRequested;

    public event Action? LogoutRequested;
    public event Action? ProfileRequested;

    public void SetError(string? message) => _error.SetMessage(message);

    private static StackPanel BuildCurrentUser(AuthSession auth)
    {
        return new StackPanel()
            .Spacing(4)
            .Children(
                new Label()
                    .Text("当前账号")
                    .FontSize(10)
                    .SemiBold(),
                new Label()
                    .Text(auth.User.Nickname)
                    .FontSize(14)
                    .Bold()
                    .TextTrimming(TextTrimming.CharacterEllipsis),
                new Label().Text(auth.Stored.Account).FontSize(11),
                new Label().Text(auth.Stored.Server).FontSize(10));
    }

    private UIElement BuildSessionRow(StoredSession session, bool active)
    {
        var displayName = string.IsNullOrWhiteSpace(session.Nickname)
            ? session.Account
            : session.Nickname;

        var title = new Label()
            .Text(displayName)
            .FontSize(12)
            .Bold()
            .TextTrimming(TextTrimming.CharacterEllipsis);

        var subtitle = new Label().Text(session.Server).FontSize(10)
            .TextTrimming(TextTrimming.CharacterEllipsis);

        var content = new Grid()
            .Columns("*,Auto")
            .Children(new StackPanel()
                .Spacing(1)
                .VerticalAlignment(VerticalAlignment.Center)
                .Children(title, subtitle)
                .GridPosition(0, 0));

        if (active)
        {
            content.Add(new Label()
                .Text("当前")
                .FontSize(10)
                .Margin(8, 0, 0, 0)
                .VerticalAlignment(VerticalAlignment.Center)
                .GridPosition(0, 1));
            return content.Padding(8, 7);
        }

        var row = new TextButton { Content = content }.Padding(8, 7);
        row.Click += () => SwitchRequested?.Invoke(session);
        return row;
    }

    private sealed class ErrorMessage : MaterialContentControl
    {
        private readonly Label _label = new Label().TextWrapping(TextWrapping.Wrap);

        public ErrorMessage()
        {
            Content = _label;
            OnMaterialThemeChanged(MaterialTheme);
        }

        public void SetMessage(string? message)
        {
            _label.Text = message ?? string.Empty;
            IsVisible = !string.IsNullOrWhiteSpace(message);
        }

        protected override void OnMaterialThemeChanged(MaterialTheme theme)
        {
            _label.Foreground = theme.Colors.Error;
            _label.FontSize = theme.Typography.BodySmall.FontSize;
        }
    }
}
