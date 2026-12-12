package io.github.moonleeeaf.lingcat.ui.screens.main

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import io.github.moonleeeaf.lingcat.R
import io.github.moonleeeaf.lingcat.net.LingCatClientManager
import io.github.moonleeeaf.lingcat.ui.Feedback
import io.github.moonleeeaf.lingcat.ui.uiText
import lingcat.client_protocol.UserApi
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun DeviceSessionsDialog(onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    var sessions by remember { mutableStateOf<List<UserApi.DeviceSessionInfo>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var pendingRevoke by remember { mutableStateOf<UserApi.DeviceSessionInfo?>(null) }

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
                sessions = withContext(Dispatchers.IO) { UserApi.listSessions(client, token) }
            } catch (e: Exception) {
                Feedback.show(uiText(R.string.account_devices_load_failed))
            } finally {
                loading = false
            }
        }
    }

    LaunchedEffect(Unit) { refresh() }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.account_devices)) },
        text = {
            if (loading) {
                Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(modifier = Modifier.size(28.dp), strokeWidth = 3.dp)
                }
            } else if (sessions.isEmpty()) {
                Text(stringResource(R.string.account_devices_empty))
            } else {
                LazyColumn(Modifier.heightIn(max = 420.dp)) {
                    items(sessions, key = { it.sessionId }) { session ->
                        ListItem(
                            headlineContent = {
                                Text(session.deviceName ?: session.deviceId ?: session.sessionId)
                            },
                            supportingContent = {
                                Text(
                                    stringResource(
                                        R.string.account_devices_last_seen,
                                        formatDeviceTime(session.lastSeenAt),
                                    ) + if (session.current) " · " + stringResource(R.string.account_devices_current) else ""
                                )
                            },
                            trailingContent = {
                                if (!session.current) {
                                    TextButton(onClick = { pendingRevoke = session }) {
                                        Text(stringResource(R.string.account_devices_revoke))
                                    }
                                }
                            },
                        )
                        HorizontalDivider()
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = { refresh() }) { Text(stringResource(R.string.action_refresh)) }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text(stringResource(R.string.action_close)) }
        },
    )

    pendingRevoke?.let { session ->
        AlertDialog(
            onDismissRequest = { pendingRevoke = null },
            title = { Text(stringResource(R.string.account_devices_revoke_title)) },
            text = {
                Text(stringResource(R.string.account_devices_revoke_message,
                    session.deviceName ?: session.deviceId ?: session.sessionId))
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        pendingRevoke = null
                        val client = LingCatClientManager.currentClient
                        val token = LingCatClientManager.currentToken
                        if (client == null || token == null) return@TextButton
                        scope.launch {
                            try {
                                withContext(Dispatchers.IO) {
                                    UserApi.revokeSession(client, token, session.sessionId)
                                }
                                Feedback.show(uiText(R.string.account_devices_revoked))
                                refresh()
                            } catch (e: Exception) {
                                Feedback.show(uiText(R.string.account_devices_revoke_failed))
                            }
                        }
                    },
                ) {
                    Text(stringResource(R.string.account_devices_revoke))
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingRevoke = null }) { Text(stringResource(R.string.action_cancel)) }
            },
        )
    }
}

private fun formatDeviceTime(value: Long): String {
    if (value <= 0) return "—"
    return SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.getDefault()).format(Date(value))
}
