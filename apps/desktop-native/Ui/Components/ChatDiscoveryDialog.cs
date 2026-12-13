using System.Text.Json;
using Aprillz.MewUI;
using Aprillz.MewUI.Controls;
using LingCat.ClientProtocol.Client;
using LingCat_Desktop.Services;
using MewUI.Material.Controls;

namespace LingCat_Desktop.Ui.Components;

internal sealed record ChatSearchSelection(Chat Chat, uint? MessageId = null);

internal static class ChatDiscoveryDialog
{
    public static Chat? Open(Window owner, AuthSession auth)
    {
        var dialog = new ProfileDialog("打开对话");
        dialog.Window.Resizable(460, 300, 360, 260, 720, 560);
        var input = new OutlinedTextField { Label = "对话标识符 / 用户名 / 用户 ID" };
        Chat? selected = null;
        void Select(Chat chat) { selected = chat; dialog.Window.Close(); }
        void Submit()
        {
            var identifier = input.Text.Trim();
            if (identifier.Length == 0) { dialog.SetStatus("请输入对话标识符、用户名或用户 ID。", error: true); return; }
            dialog.Run("正在打开对话...", "打开对话失败", async () =>
            {
                var id = await ChatApi.ResolveChatIdentifierAsync(auth.Client, new(auth.Stored.Token, identifier)).ConfigureAwait(false);
                return await ChatApi.QueryChatInfoAsync(auth.Client, new(auth.Stored.Token, id)).ConfigureAwait(false);
            }, chat =>
            {
                if (chat.IsMember != false) { Select(chat); return; }
                dialog.Clear();
                dialog.Add(ProfileDialog.Text(chat.Title ?? chat.ChatUnique ?? chat.Id, UiTheme.Type.TitleLarge.FontSize));
                if (CanJoin(chat))
                {
                    var join = new FilledButton().Content("加入对话");
                    join.Click += () => dialog.Run("正在加入...", "加入对话失败", () =>
                        GroupApi.JoinChatAsync(auth.Client, new(auth.Stored.Token, chat.Id)), result =>
                        {
                            if (result.PendingApproval)
                            {
                                join.IsEnabled = false;
                                dialog.SetStatus("加入对话申请已提交");
                            }
                            else Select(chat with { IsMember = true });
                        });
                    dialog.Add(join);
                }
                else dialog.SetStatus("你不是该对话的成员，此对话未开放加入");
            });
        }

        input.SubmitRequested += Submit;
        dialog.Add(input);
        dialog.Add(new FilledButton().Content("打开").HorizontalAlignment(HorizontalAlignment.Right).OnClick(Submit));
        dialog.Show(owner, () => input.Editor.Focus());
        return selected;
    }

    private static readonly string SearchHistoryPath = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "LingCat", "search_history.txt");
    private static readonly List<string> SearchHistory = LoadSearchHistory();

    private static List<string> LoadSearchHistory()
    {
        try
        {
            return File.Exists(SearchHistoryPath)
                ? File.ReadAllLines(SearchHistoryPath).Where(line => !string.IsNullOrWhiteSpace(line)).Take(8).ToList()
                : [];
        }
        catch { return []; }
    }

    private static void SaveSearchHistory()
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(SearchHistoryPath)!);
            File.WriteAllLines(SearchHistoryPath, SearchHistory);
        }
        catch { }
    }

    public static ChatSearchSelection? Search(Window owner, AuthSession auth)
    {
        var window = new Window { Title = "搜索", StartupLocation = WindowStartupLocation.CenterOwner, Padding = Thickness.Zero };
        window.Resizable(500, 520, 360, 340, 850, 800);
        var input = new MaterialSearchBar { Variant = MaterialTextFieldVariant.Outlined, Placeholder = "搜索对话标题、标识符或用户...", ClearButtonText = "清除" };
        var feedback = ProfileDialog.Text("输入关键词查找对话或消息", 12, UiTheme.TextSecondary);
        var results = new StackPanel().Spacing(4);
        var historyPanel = new StackPanel().Spacing(4);
        var historyButtons = new StackPanel { Orientation = Orientation.Horizontal }.Spacing(6);
        var progress = new MaterialProgressBar { IsVisible = false, Height = 4 };
        var chatMode = new MaterialButton { Content = new Label().Text("对话"), Variant = MaterialButtonVariant.FilledTonal };
        var messageMode = new MaterialButton { Content = new Label().Text("消息"), Variant = MaterialButtonVariant.Text };
        var modePanel = new StackPanel { Orientation = Orientation.Horizontal }.Spacing(6).Children(chatMode, messageMode);
        historyPanel.Children(ProfileDialog.Text("最近搜索", 12, UiTheme.TextSecondary), historyButtons);
        historyPanel.IsVisible = false;

        ChatSearchSelection? selected = null;
        var mode = "chats";
        var chatKeyword = string.Empty;
        var messageKeyword = string.Empty;
        var chatResults = new List<Chat>();
        var messageResults = new List<Message>();
        var messageChats = new Dictionary<string, Chat>();
        var messageHasMore = false;
        var messageQuery = string.Empty;
        var loadingMore = false;
        int revision = 0;
        bool closed = false;
        window.Closed += () => closed = true;
        window.Loaded += () => input.Editor.Focus();
        window.PreviewKeyDown += e => { if (e.Key == Key.Escape) { e.Handled = true; window.Close(); } };

        string CurrentKeyword() => mode == "chats" ? chatKeyword : messageKeyword;

        void Remember(string term)
        {
            term = term.Trim();
            if (term.Length == 0) return;
            SearchHistory.RemoveAll(item => item == term);
            SearchHistory.Insert(0, term);
            if (SearchHistory.Count > 8) SearchHistory.RemoveRange(8, SearchHistory.Count - 8);
            SaveSearchHistory();
        }

        void ShowHistory()
        {
            historyButtons.Clear();
            foreach (var term in SearchHistory.Take(6))
            {
                var value = term;
                historyButtons.Add(new TextButton().Content(value).OnClick(() =>
                {
                    input.Text = value;
                    input.Editor.Focus();
                }));
            }
            historyPanel.IsVisible = input.Text.Trim().Length == 0 && SearchHistory.Count > 0;
        }

        void UpdateMode()
        {
            chatMode.Variant = mode == "chats" ? MaterialButtonVariant.FilledTonal : MaterialButtonVariant.Text;
            messageMode.Variant = mode == "messages" ? MaterialButtonVariant.FilledTonal : MaterialButtonVariant.Text;
            input.Placeholder = mode == "chats" ? "搜索对话标题、标识符或用户..." : "搜索消息内容...";
            feedback.Text = mode == "chats" ? "输入关键词查找对话" : "输入关键词搜索消息";
        }

        void RenderResults()
        {
            results.Clear();
            if (mode == "chats")
            {
                foreach (var chat in chatResults) AddChatRow(chat);
            }
            else
            {
                foreach (var message in messageResults)
                    if (messageChats.TryGetValue(message.ChatId, out var chat)) AddMessageRow(chat, message);
                if (messageHasMore)
                {
                    var more = new TextButton().Content(loadingMore ? "正在加载…" : "加载更多消息")
                        .HorizontalAlignment(HorizontalAlignment.Center);
                    more.IsEnabled = !loadingMore;
                    more.Click += () => _ = LoadMoreMessages();
                    results.Add(more);
                }
            }
        }

        void AddChatRow(Chat chat)
        {
            var summary = ChatService.ToSummary(chat);
            var title = ProfileDialog.Text(auth.Profiles.ChatTitle(summary));
            var snippet = ProfileDialog.Text(summary.Snippet.ReplaceLineEndings(" "), 12, UiTheme.TextSecondary);
            title.TextWrapping = snippet.TextWrapping = TextWrapping.NoWrap;
            title.TextTrimming = snippet.TextTrimming = TextTrimming.CharacterEllipsis;
            snippet.IsVisible = snippet.Text.Length != 0;
            var avatar = new UserAvatar(chat.AvatarFileHash, auth, 36).Root;
            var row = new Grid().Columns("Auto,*").Children(avatar.VerticalAlignment(VerticalAlignment.Center).GridPosition(0, 0),
                new StackPanel().Spacing(2).Children(title, snippet).Margin(10, 0, 0, 0).GridPosition(0, 1));
            results.Add(new TextButton { Content = row }.Padding(8, 4).OnClick(() =>
            {
                Remember(chatKeyword);
                selected = new ChatSearchSelection(chat);
                window.Close();
            }));
        }

        void AddMessageRow(Chat chat, Message message)
        {
            var summary = ChatService.ToSummary(chat);
            var snippetText = Snippet(message.Text.ReplaceLineEndings(" "), messageQuery);
            var title = new RichMessageText(snippetText, HighlightEntities(snippetText, messageQuery), _ => { })
            {
                FontSize = 13,
                Foreground = UiTheme.Text,
            };
            var snippet = ProfileDialog.Text(
                $"{auth.Profiles.ChatTitle(summary)} · {message.SenderUserId ?? "未知用户"} · {DateTimeOffset.FromUnixTimeMilliseconds((long)message.Time).ToLocalTime():yyyy-MM-dd HH:mm}",
                12, UiTheme.TextSecondary);
            snippet.TextWrapping = TextWrapping.NoWrap;
            snippet.TextTrimming = TextTrimming.CharacterEllipsis;
            var avatar = new UserAvatar(chat.AvatarFileHash, auth, 36).Root;
            var row = new Grid().Columns("Auto,*").Children(avatar.VerticalAlignment(VerticalAlignment.Center).GridPosition(0, 0),
                new StackPanel().Spacing(2).Children(title, snippet).Margin(10, 0, 0, 0).GridPosition(0, 1));
            results.Add(new TextButton { Content = row }.Padding(8, 4).OnClick(() =>
            {
                Remember(messageQuery);
                selected = new ChatSearchSelection(chat, message.Id);
                window.Close();
            }));
        }

        void SwitchMode(string next)
        {
            if (mode == next) return;
            mode = next;
            UpdateMode();
            var target = CurrentKeyword();
            var changed = input.Text != target;
            input.Text = target;
            ShowHistory();
            if (!changed) _ = SearchAsync(target);
        }

        chatMode.Click += () => SwitchMode("chats");
        messageMode.Click += () => SwitchMode("messages");
        input.Editor.TextChanged += text =>
        {
            if (mode == "chats") chatKeyword = text.Trim();
            else messageKeyword = text.Trim();
            _ = SearchAsync(text.Trim());
        };

        async Task SearchAsync(string keyword)
        {
            int request = ++revision;
            results.Clear();
            bool searching = keyword.Length != 0;
            progress.IsVisible = progress.IsIndeterminate = searching;
            feedback.Foreground = UiTheme.TextSecondary;
            feedback.Text = searching ? "正在搜索…" : mode == "chats" ? "输入关键词查找对话" : "输入关键词搜索消息";
            ShowHistory();
            if (!searching) return;

            await Task.Delay(300).ConfigureAwait(false);
            UiThread.Post(() =>
            {
                if (!closed && request == revision) _ = FetchAsync(keyword, request);
            });
        }

        async Task FetchAsync(string keyword, int request)
        {
            try
            {
                if (mode == "chats")
                {
                    var chats = await ChatApi.SearchMyChatsAsync(auth.Client, new(auth.Stored.Token, keyword, Limit: 100)).ConfigureAwait(false);
                    UiThread.Post(() =>
                    {
                        if (!Complete(request, chats.Count == 0 ? "没有找到匹配的对话" : $"找到 {chats.Count} 个对话")) return;
                        chatResults = chats.ToList();
                        RenderResults();
                    });
                }
                else
                {
                    var page = await MessageApi.SearchChatMessagesAsync(auth.Client,
                        new MessageApi.SearchChatMessagesOptions(auth.Stored.Token, keyword, Limit: 50)).ConfigureAwait(false);
                    var chatMap = await LoadMessageChats(page.Messages).ConfigureAwait(false);
                    UiThread.Post(() =>
                    {
                        int total = page.Messages.Count;
                        if (!Complete(request, total == 0 ? "没有找到匹配的消息" : $"找到 {total} 条消息")) return;
                        messageQuery = keyword;
                        messageResults = page.Messages.ToList();
                        messageChats = chatMap;
                        messageHasMore = page.HasMore;
                        RenderResults();
                    });
                }
            }
            catch (Exception ex)
            {
                UiThread.Post(() => Complete(request, $"搜索失败：{ex.Message}", error: true));
            }
        }

        async Task LoadMoreMessages()
        {
            if (loadingMore || !messageHasMore || messageQuery.Length == 0) return;
            loadingMore = true;
            int request = revision;
            RenderResults();
            try
            {
                var page = await MessageApi.SearchChatMessagesAsync(auth.Client,
                    new MessageApi.SearchChatMessagesOptions(auth.Stored.Token, messageQuery, Limit: 50, Offset: (uint)messageResults.Count)).ConfigureAwait(false);
                var newChats = await LoadMessageChats(page.Messages).ConfigureAwait(false);
                UiThread.Post(() =>
                {
                    if (closed || request != revision) return;
                    foreach (var (id, chat) in newChats) messageChats[id] = chat;
                    messageResults.AddRange(page.Messages.Where(message =>
                        !messageResults.Any(item => item.ChatId == message.ChatId && item.Id == message.Id)));
                    messageHasMore = page.HasMore;
                    loadingMore = false;
                    RenderResults();
                });
            }
            catch (Exception ex)
            {
                UiThread.Post(() =>
                {
                    loadingMore = false;
                    feedback.Foreground = UiTheme.Danger;
                    feedback.Text = $"加载更多失败：{ex.Message}";
                    RenderResults();
                });
            }
        }

        async Task<Dictionary<string, Chat>> LoadMessageChats(IReadOnlyList<Message> messages)
        {
            var map = new Dictionary<string, Chat>();
            foreach (var chatId in messages.Select(message => message.ChatId).Distinct())
            {
                try { map[chatId] = await ChatApi.QueryChatInfoAsync(auth.Client, new(auth.Stored.Token, chatId)).ConfigureAwait(false); }
                catch { }
            }
            return map;
        }

        bool Complete(int request, string status, bool error = false)
        {
            if (closed || request != revision) return false;
            progress.IsVisible = progress.IsIndeterminate = false;
            feedback.Foreground = error ? UiTheme.Danger : UiTheme.TextSecondary;
            feedback.Text = status;
            return true;
        }

        UpdateMode();
        ShowHistory();
        window.Content = new MaterialSurface
        {
            Variant = MaterialSurfaceVariant.Dialog, CornerRadius = 0, Padding = new Thickness(16),
            Content = new Grid().Rows("Auto,Auto,Auto,*,Auto").Children(
                new StackPanel().Spacing(6).Children(modePanel, input).GridPosition(0, 0),
                historyPanel.Margin(0, 6, 0, 0).GridPosition(1, 0),
                new StackPanel().Spacing(4).Children(progress, feedback).Margin(0, 8, 0, 6).GridPosition(2, 0),
                new ScrollViewer().VerticalScroll(ScrollMode.Auto).HorizontalScroll(ScrollMode.Disabled).Content(results).GridPosition(3, 0),
                new TextButton().Content("关闭").HorizontalAlignment(HorizontalAlignment.Right).OnClick(window.Close).GridPosition(4, 0)),
        };
        try { window.ShowDialog(owner); }
        finally { closed = true; }
        return selected;
    }

    private static string Snippet(string text, string keyword)
    {
        const int max = 120;
        if (text.Length <= max) return text;
        int index = keyword.Length == 0 ? -1 : text.IndexOf(keyword, StringComparison.OrdinalIgnoreCase);
        int start = index < 0 ? 0 : Math.Max(0, index - 36);
        if (start + max >= text.Length) start = Math.Max(0, text.Length - max);
        return (start > 0 ? "…" : "") + text.Substring(start, Math.Min(max, text.Length - start)) + (start + max < text.Length ? "…" : "");
    }

    private static IReadOnlyList<MessageEntity> HighlightEntities(string text, string keyword)
    {
        var entities = new List<MessageEntity>();
        if (keyword.Length == 0) return entities;
        int start = 0;
        while (start < text.Length)
        {
            int index = text.IndexOf(keyword, start, StringComparison.OrdinalIgnoreCase);
            if (index < 0) break;
            entities.Add(new MessageEntity { Type = "link", Offset = (uint)index, Length = (uint)keyword.Length });
            start = index + keyword.Length;
        }
        return entities;
    }

    private static bool CanJoin(Chat chat)
    {
        if (chat.Type != "group" || string.IsNullOrWhiteSpace(chat.Settings)) return false;
        try
        {
            using var settings = JsonDocument.Parse(chat.Settings);
            return settings.RootElement.ValueKind == JsonValueKind.Object &&
                settings.RootElement.TryGetProperty("allow_join", out var allow) && allow.ValueKind == JsonValueKind.True;
        }
        catch (JsonException) { return false; }
    }
}
