package io.github.moonleeeaf.lingcat.ui.screens.main

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.moonleeeaf.lingcat.R
import io.github.moonleeeaf.lingcat.data.ProfileCache
import io.github.moonleeeaf.lingcat.net.LingCatClientManager
import io.github.moonleeeaf.lingcat.ui.Feedback
import io.github.moonleeeaf.lingcat.ui.rememberUserDisplayName
import io.github.moonleeeaf.lingcat.ui.screens.chat.ChatNavigationTarget
import io.github.moonleeeaf.lingcat.ui.uiText
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import lingcat.classes.Classes.IChat
import lingcat.classes.Classes.IMessage
import lingcat.client_protocol.ChatApi
import lingcat.client_protocol.MessageApi

private enum class SearchMode { Chats, Messages }

@Composable
fun GlobalSearchDialog(
    onDismiss: () -> Unit,
    onOpenChat: (String) -> Unit,
) {
    var mode by remember { mutableStateOf(SearchMode.Chats) }
    var keyword by remember { mutableStateOf("") }
    var chats by remember { mutableStateOf<List<IChat>>(emptyList()) }
    var messages by remember { mutableStateOf<List<IMessage>>(emptyList()) }
    var loading by remember { mutableStateOf(false) }

    LaunchedEffect(keyword, mode) {
        val query = keyword.trim()
        if (query.isEmpty()) {
            chats = emptyList()
            messages = emptyList()
            loading = false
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
                messages = emptyList()
            } else {
                messages = withContext(Dispatchers.IO) {
                    MessageApi.searchChatMessages(client, token, null, query, 50, 0)
                }
                chats = emptyList()
            }
        } catch (e: Exception) {
            Feedback.show(uiText(R.string.global_search_failed))
            chats = emptyList()
            messages = emptyList()
        } finally {
            loading = false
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
                    onValueChange = { keyword = it },
                    modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                    placeholder = {
                        Text(stringResource(
                            if (mode == SearchMode.Chats) R.string.global_search_chat_hint
                            else R.string.global_search_message_hint
                        ))
                    },
                    singleLine = true,
                )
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
                                headlineContent = { Text(chat.title.ifBlank { chat.id }, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                                supportingContent = { Text(chat.lastMessageText, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                                modifier = Modifier.clickable {
                                    onDismiss()
                                    onOpenChat(chat.id)
                                },
                            )
                        }
                    }
                    else -> LazyColumn(Modifier.heightIn(max = 360.dp)) {
                        items(messages, key = { "${it.chatId}:${it.id}" }) { message ->
                            ListItem(
                                headlineContent = {
                                    Text(message.text.ifBlank { stringResource(R.string.message_recalled) }, maxLines = 1, overflow = TextOverflow.Ellipsis)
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
                                    ChatNavigationTarget.set(message.chatId, message.id)
                                    onDismiss()
                                    onOpenChat(message.chatId)
                                },
                            )
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.action_close)) } },
    )
}
