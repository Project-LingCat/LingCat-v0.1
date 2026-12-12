package io.github.moonleeeaf.lingcat.ui.screens.main

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.clickable
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Circle
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import io.github.moonleeeaf.lingcat.R
import io.github.moonleeeaf.lingcat.net.LingCatClientManager
import io.github.moonleeeaf.lingcat.ui.Feedback
import io.github.moonleeeaf.lingcat.ui.screens.chat.JoinRequestsDialog
import io.github.moonleeeaf.lingcat.ui.uiText
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import lingcat.client_protocol.NotificationApi
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun NotificationsDialog(onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    var items by remember { mutableStateOf<List<NotificationApi.NotificationItem>>(emptyList()) }
    var unread by remember { mutableStateOf(0L) }
    var loading by remember { mutableStateOf(true) }
    var joinRequestsChatId by remember { mutableStateOf<String?>(null) }

    fun refresh() {
        val client = LingCatClientManager.currentClient
        val token = LingCatClientManager.currentToken
        if (client == null || token == null) {
            loading = false
            return
        }
        scope.launch {
            loading = true
            try {
                val page = withContext(Dispatchers.IO) { NotificationApi.list(client, token, 100) }
                items = page.notifications
                unread = page.unreadCount
            } catch (e: Exception) {
                Feedback.show(uiText(R.string.notifications_load_failed))
            } finally {
                loading = false
            }
        }
    }

    LaunchedEffect(Unit) { refresh() }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Text(if (unread > 0) stringResource(R.string.notifications_unread, unread) else stringResource(R.string.notifications))
        },
        text = {
            if (loading) {
                Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(modifier = Modifier.size(28.dp), strokeWidth = 3.dp)
                }
            } else if (items.isEmpty()) {
                Text(stringResource(R.string.notifications_empty))
            } else {
                LazyColumn(Modifier.heightIn(max = 420.dp)) {
                    items(items, key = { it.id }) { item ->
                        ListItem(
                            modifier = Modifier.clickable(enabled = item.type == "join_request" && item.chatId != null) {
                                if (item.type == "join_request") joinRequestsChatId = item.chatId
                            },
                            headlineContent = { Text(item.title ?: stringResource(R.string.notifications)) },
                            supportingContent = {
                                Text((item.body ?: "") + " · " + formatNotificationTime(item.createdAt))
                            },
                            trailingContent = {
                                if (item.isUnread) {
                                    Icon(
                                        imageVector = Icons.Default.Circle,
                                        contentDescription = null,
                                        modifier = Modifier.size(10.dp),
                                        tint = MaterialTheme.colorScheme.primary,
                                    )
                                }
                            },
                        )
                        HorizontalDivider()
                    }
                }
            }
        },
        confirmButton = {
            TextButton(
                onClick = {
                    val client = LingCatClientManager.currentClient
                    val token = LingCatClientManager.currentToken
                    if (client == null || token == null) return@TextButton
                    scope.launch {
                        try {
                            unread = withContext(Dispatchers.IO) {
                                NotificationApi.markRead(client, token, emptyList(), true)
                            }
                            items = items.map { it.copyReadAt(System.currentTimeMillis()) }
                            Feedback.show(uiText(R.string.notifications_marked_read))
                        } catch (e: Exception) {
                            Feedback.show(uiText(R.string.notifications_mark_read_failed))
                        }
                    }
                },
            ) {
                Text(stringResource(R.string.notifications_mark_all_read))
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text(stringResource(R.string.action_close)) }
        },
    )

    joinRequestsChatId?.let { chatId ->
        JoinRequestsDialog(chatId = chatId, onDismiss = { joinRequestsChatId = null })
    }
}

private fun NotificationApi.NotificationItem.copyReadAt(at: Long): NotificationApi.NotificationItem {
    return NotificationApi.NotificationItem(id, type, title, body, chatId, messageId, createdAt, at)
}

private fun formatNotificationTime(value: Long): String {
    if (value <= 0) return ""
    return SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.getDefault()).format(Date(value))
}
