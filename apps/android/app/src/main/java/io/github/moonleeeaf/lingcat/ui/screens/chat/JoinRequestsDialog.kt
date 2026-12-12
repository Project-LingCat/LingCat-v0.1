package io.github.moonleeeaf.lingcat.ui.screens.chat

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import io.github.moonleeeaf.lingcat.R
import io.github.moonleeeaf.lingcat.data.ProfileCache
import io.github.moonleeeaf.lingcat.net.LingCatClientManager
import io.github.moonleeeaf.lingcat.ui.Feedback
import io.github.moonleeeaf.lingcat.ui.uiText
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import lingcat.classes.Classes.IJoinChatRequest
import lingcat.client_protocol.GroupApi
import lingcat.protocol.Methods
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun JoinRequestsDialog(chatId: String, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    var items by remember { mutableStateOf<List<IJoinChatRequest>>(emptyList()) }
    var names by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var loading by remember { mutableStateOf(true) }
    var busyId by remember { mutableStateOf<String?>(null) }

    suspend fun load() {
        val client = LingCatClientManager.currentClient
        val token = LingCatClientManager.currentToken
        if (client == null || token == null) {
            loading = false
            return
        }
        loading = true
        try {
            val requests = withContext(Dispatchers.IO) {
                GroupApi.listJoinRequests(client, token, chatId)
            }
            items = requests
            names = requests.mapNotNull { request ->
                ProfileCache.requireUser(request.userId)?.let { request.userId to it.nickname }
            }.toMap()
        } catch (e: Exception) {
            Feedback.show(uiText(R.string.join_requests_load_failed))
        } finally {
            loading = false
        }
    }

    fun review(request: IJoinChatRequest, approve: Boolean) {
        if (busyId != null) return
        busyId = request.id
        scope.launch {
            try {
                val client = LingCatClientManager.currentClient
                val token = LingCatClientManager.currentToken
                if (client == null || token == null) return@launch
                withContext(Dispatchers.IO) {
                    GroupApi.reviewJoinRequest(client, token, request.id, approve)
                }
                Feedback.show(uiText(if (approve) R.string.join_requests_approved else R.string.join_requests_rejected))
                load()
            } catch (e: Exception) {
                Feedback.show(uiText(R.string.join_requests_review_failed))
            } finally {
                busyId = null
            }
        }
    }

    LaunchedEffect(chatId) {
        load()
        LingCatClientManager.globalEvents.collect { pkg ->
            if (pkg.method_id != Methods.Join_Requests_Changed_Event) return@collect
            try {
                val event = lingcat.methods.Methods.Join_Requests_Changed_Event.parseFrom(pkg.data)
                if (event.chatId == chatId) load()
            } catch (_: Exception) {
            }
        }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.join_requests_title)) },
        text = {
            when {
                loading -> Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator()
                }
                items.isEmpty() -> Text(stringResource(R.string.join_requests_empty))
                else -> LazyColumn(Modifier.heightIn(max = 420.dp)) {
                    items(items, key = { it.id }) { request ->
                        Column(Modifier.fillMaxWidth().padding(vertical = 8.dp)) {
                            Text(names[request.userId] ?: request.userId, style = MaterialTheme.typography.titleSmall)
                            Text(
                                request.answer.ifBlank { stringResource(R.string.join_requests_no_answer) },
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Text(
                                SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.getDefault()).format(Date(request.createdAt)),
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.End,
                            ) {
                                TextButton(
                                    enabled = busyId == null,
                                    onClick = { review(request, true) },
                                ) { Text(stringResource(R.string.join_requests_approve)) }
                                TextButton(
                                    enabled = busyId == null,
                                    onClick = { review(request, false) },
                                ) { Text(stringResource(R.string.join_requests_reject)) }
                            }
                        }
                        HorizontalDivider()
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) { Text(stringResource(R.string.action_close)) }
        },
    )
}
