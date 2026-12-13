package io.github.moonleeeaf.lingcat.ui.screens.main

import android.content.Context
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import io.github.moonleeeaf.lingcat.R
import io.github.moonleeeaf.lingcat.data.ProfileCache
import io.github.moonleeeaf.lingcat.net.LingCatClientManager
import io.github.moonleeeaf.lingcat.ui.Feedback
import io.github.moonleeeaf.lingcat.ui.components.LingCatAvatar
import io.github.moonleeeaf.lingcat.ui.rememberUserDisplayName
import io.github.moonleeeaf.lingcat.ui.screens.chat.ChatNavigationTarget
import io.github.moonleeeaf.lingcat.ui.uiText
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import lingcat.classes.Classes.IChat
import lingcat.classes.Classes.IMessage
import lingcat.client_protocol.ChatApi
import lingcat.client_protocol.MessageApi

private enum class SearchMode { Chats, Messages }

private const val SEARCH_HISTORY_PREF = "search_history"

@Composable
private fun highlighted(text: String, keyword: String): AnnotatedString {
    val accent = MaterialTheme.colorScheme.primary
    return remember(text, keyword, accent) {
        buildAnnotatedString {
            val query = keyword.trim()
            if (query.isEmpty()) {
                append(text)
                return@buildAnnotatedString
            }
            var start = 0
            while (start < text.length) {
                val index = text.indexOf(query, start, ignoreCase = true)
                if (index < 0) {
                    append(text.substring(start))
                    break
                }
                append(text.substring(start, index))
                withStyle(SpanStyle(fontWeight = FontWeight.Bold, color = accent)) {
                    append(text.substring(index, index + query.length))
                }
                start = index + query.length
            }
        }
    }
}

@Composable
private fun searchHistory(context: Context): Pair<List<String>, (String) -> Unit> {
    val prefs = remember { context.getSharedPreferences("lingcat_search", Context.MODE_PRIVATE) }
    var history by remember {
        mutableStateOf(prefs.getString(SEARCH_HISTORY_PREF, "")?.split('\n')?.filter { it.isNotBlank() } ?: emptyList())
    }
    val rememberTerm: (String) -> Unit = { raw ->
        val term = raw.trim()
        if (term.isNotEmpty()) {
            history = (listOf(term) + history.filter { it != term }).take(8)
            prefs.edit().putString(SEARCH_HISTORY_PREF, history.joinToString("\n")).apply()
        }
    }
    return history to rememberTerm
}

@Composable
fun GlobalSearchDialog(
    onDismiss: () -> Unit,
    onOpenChat: (String) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var mode by remember { mutableStateOf(SearchMode.Chats) }
    var chatKeyword by remember { mutableStateOf("") }
    var messageKeyword by remember { mutableStateOf("") }
    val keyword = if (mode == SearchMode.Chats) chatKeyword else messageKeyword
    fun setKeyword(value: String) {
        if (mode == SearchMode.Chats) chatKeyword = value else messageKeyword = value
    }

    var chats by remember { mutableStateOf<List<IChat>>(emptyList()) }
    var messages by remember { mutableStateOf<List<IMessage>>(emptyList()) }
    var loading by remember { mutableStateOf(false) }
    var messageHasMore by remember { mutableStateOf(false) }
    var messageLoadingMore by remember { mutableStateOf(false) }
    val (history, rememberTerm) = searchHistory(context)

    LaunchedEffect(keyword, mode) {
        val query = keyword.trim()
        if (query.isEmpty()) {
            loading = false
            if (mode == SearchMode.Chats) chats = emptyList()
            else {
                messages = emptyList()
                messageHasMore = false
            }
            return@LaunchedEffect
        }
        loading = true
        delay(300)
        try {
            val client = LingCatClientManager.currentClient
            val token = LingCatClientManager.currentToken
            if (client == null || token == null) return@LaunchedEffect
            if (mode == SearchMode.Chats) {
                chats = withContext(Dispatchers.IO) { ChatApi.searchMyChats(client, token, query, 100) }
            } else {
                val page = withContext(Dispatchers.IO) {
                    MessageApi.searchChatMessagesPage(client, token, null, query, 50, 0)
                }
                messages = page.messages
                messageHasMore = page.hasMore
            }
        } catch (e: Exception) {
            Feedback.show(uiText(R.string.global_search_failed))
            if (mode == SearchMode.Chats) chats = emptyList()
            else {
                messages = emptyList()
                messageHasMore = false
            }
        } finally {
            loading = false
        }
    }

    fun loadMoreMessages() {
        if (messageLoadingMore || !messageHasMore) return
        val query = messageKeyword.trim()
        if (query.isEmpty()) return
        messageLoadingMore = true
        scope.launch {
            try {
                val client = LingCatClientManager.currentClient
                val token = LingCatClientManager.currentToken
                if (client == null || token == null) return@launch
                val page = withContext(Dispatchers.IO) {
                    MessageApi.searchChatMessagesPage(client, token, null, query, 50, messages.size)
                }
                messages = (messages + page.messages).distinctBy { "${it.chatId}:${it.id}" }
                messageHasMore = page.hasMore
            } catch (e: Exception) {
                Feedback.show(uiText(R.string.global_search_failed))
            } finally {
                messageLoadingMore = false
            }
        }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.global_search)) },
        text = {
            Column(Modifier.fillMaxWidth()) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(
                        selected = mode == SearchMode.Chats,
                        onClick = { mode = SearchMode.Chats },
                        label = { Text(stringResource(R.string.global_search_chats)) },
                    )
                    FilterChip(
                        selected = mode == SearchMode.Messages,
                        onClick = { mode = SearchMode.Messages },
                        label = { Text(stringResource(R.string.global_search_messages)) },
                    )
                }
                OutlinedTextField(
                    value = keyword,
                    onValueChange = ::setKeyword,
                    modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                    placeholder = {
                        Text(stringResource(
                            if (mode == SearchMode.Chats) R.string.global_search_chat_hint
                            else R.string.global_search_message_hint
                        ))
                    },
                    singleLine = true,
                )
                if (keyword.isBlank() && history.isNotEmpty()) {
                    Spacer(Modifier.height(8.dp))
                    Text("最近搜索", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Row(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        history.take(4).forEach { term ->
                            AssistChip(onClick = { setKeyword(term) }, label = { Text(term, maxLines = 1) })
                        }
                    }
                }
                Spacer(Modifier.height(8.dp))
                when {
                    loading -> Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator()
                    }
                    keyword.isBlank() -> Unit
                    mode == SearchMode.Chats && chats.isEmpty() -> Text(stringResource(R.string.global_search_empty))
                    mode == SearchMode.Messages && messages.isEmpty() -> Text(stringResource(R.string.global_search_empty))
                    mode == SearchMode.Chats -> LazyColumn(Modifier.heightIn(max = 360.dp)) {
                        items(chats, key = { it.id }) { chat ->
                            ListItem(
                                leadingContent = {
                                    LingCatAvatar(avatarHash = chat.avatarFileHash, size = 40.dp, contentDescription = null)
                                },
                                headlineContent = {
                                    Text(highlighted(chat.title.ifBlank { chat.id }, keyword), maxLines = 1, overflow = TextOverflow.Ellipsis)
                                },
                                supportingContent = { Text(chat.lastMessageText, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                                modifier = Modifier.clickable {
                                    rememberTerm(chatKeyword)
                                    onDismiss()
                                    onOpenChat(chat.id)
                                },
                            )
                        }
                    }
                    else -> Column {
                        LazyColumn(Modifier.heightIn(max = 360.dp)) {
                            items(messages, key = { "${it.chatId}:${it.id}" }) { message ->
                                val avatarHash = message.senderUserId?.let { ProfileCache.getCachedUser(it)?.avatarFileHash }
                                    ?: ProfileCache.getCachedChat(message.chatId)?.avatarFileHash
                                ListItem(
                                    leadingContent = {
                                        LingCatAvatar(avatarHash = avatarHash, size = 40.dp, contentDescription = null)
                                    },
                                    headlineContent = {
                                        Text(
                                            highlighted(message.text.ifBlank { stringResource(R.string.message_recalled) }, messageKeyword),
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                    },
                                    supportingContent = {
                                        Text(
                                            stringResource(
                                                R.string.global_search_message_from,
                                                rememberUserDisplayName(message.senderUserId),
                                                ProfileCache.getCachedChat(message.chatId)?.title ?: message.chatId,
                                            ),
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                    },
                                    modifier = Modifier.clickable {
                                        rememberTerm(messageKeyword)
                                        ChatNavigationTarget.set(message.chatId, message.id)
                                        onDismiss()
                                        onOpenChat(message.chatId)
                                    },
                                )
                            }
                        }
                        if (messageHasMore) {
                            TextButton(
                                onClick = ::loadMoreMessages,
                                enabled = !messageLoadingMore,
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text(if (messageLoadingMore) "正在加载…" else "加载更多")
                            }
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.action_close)) } },
    )
}
