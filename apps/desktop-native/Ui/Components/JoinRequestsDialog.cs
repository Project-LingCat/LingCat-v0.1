using Aprillz.MewUI;
using Aprillz.MewUI.Controls;
using LingCat.ClientProtocol.Client;
using LingCat_Desktop.Services;
using MewUI.Material.Controls;
using ProtoMethods = Lingcat.Methods;

namespace LingCat_Desktop.Ui.Components;

internal static class JoinRequestsDialog
{
    public static void Open(Window owner, AuthSession auth, string chatId)
    {
        var dialog = new ProfileDialog("入群申请");

        void Load() => dialog.Run("正在加载入群申请…", "加载入群申请失败",
            () => GroupApi.ListJoinRequestsAsync(auth.Client,
                new GroupApi.ListJoinRequestsOptions(auth.Stored.Token, chatId)),
            requests =>
            {
                dialog.Clear();
                if (requests.Count == 0)
                {
                    dialog.Add(ProfileDialog.Text("暂无待审批申请", 13, UiTheme.TextMuted));
                    return;
                }
                foreach (var request in requests)
                    dialog.Add(BuildRow(dialog, auth, chatId, request, Load));
            });

        dialog.Action("刷新", "ic_arrow_downward.svg", Load);
        Action<Package> listener = package =>
        {
            if (package.MethodId != Methods.Join_Requests_Changed_Event) return;
            try
            {
                var changed = ProtoMethods.Join_Requests_Changed_Event.Parser.ParseFrom(package.Data);
                if (changed.ChatId == chatId) UiThread.Post(Load);
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine($"[入群申请] 事件解析失败：{ex.Message}");
            }
        };
        auth.Client.AddOnReceiveListener(listener);
        dialog.Window.Closed += () => auth.Client.RemoveOnReceiveListener(listener);
        dialog.Show(owner, Load);
    }

    private static UIElement BuildRow(ProfileDialog dialog, AuthSession auth, string chatId, JoinRequest request, Action reload)
    {
        var title = new Label().Text(request.UserId).FontSize(13).Bold();
        var answer = new Label().Text(string.IsNullOrWhiteSpace(request.Answer) ? "未填写申请理由" : request.Answer)
            .FontSize(11).Foreground(UiTheme.TextSecondary).TextWrapping(TextWrapping.Wrap);
        var actions = new StackPanel { Orientation = Orientation.Horizontal }.Spacing(6);
        var approve = new FilledTonalButton().Content("批准");
        var reject = new OutlinedButton().Content("拒绝");

        void Review(bool accepted)
        {
            approve.IsEnabled = reject.IsEnabled = false;
            dialog.Run(accepted ? "正在批准…" : "正在拒绝…", "处理入群申请失败",
                () => GroupApi.ReviewJoinRequestAsync(auth.Client,
                    new GroupApi.ReviewJoinRequestOptions(auth.Stored.Token, request.Id, accepted)),
                _ =>
                {
                    dialog.SetStatus(accepted ? "已批准入群申请" : "已拒绝入群申请");
                    reload();
                });
        }

        approve.Click += () => Review(true);
        reject.Click += () => Review(false);
        actions.Children(approve, reject);

        var row = new StackPanel().Spacing(3).Padding(8, 6).Children(title, answer, actions);
        _ = UserApi.QueryUserInfoAsync(auth.Client, new(auth.Stored.Token, request.UserId))
            .ContinueWith(task =>
            {
                if (task.IsCompletedSuccessfully)
                    UiThread.Post(() => title.Text = task.Result.Nickname);
            }, TaskScheduler.Default);
        return row;
    }
}
