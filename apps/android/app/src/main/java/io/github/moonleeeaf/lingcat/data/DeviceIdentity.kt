package io.github.moonleeeaf.lingcat.data

import android.content.Context
import java.util.UUID

/** 每个安装实例稳定的设备 ID，避免每次登录都新增一条设备会话。 */
object DeviceIdentity {
    private const val PREFS = "lingcat_device"
    private const val KEY_ID = "device_id"

    fun getOrCreate(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val existing = prefs.getString(KEY_ID, null)
        if (!existing.isNullOrEmpty()) return existing
        val id = "android-" + UUID.randomUUID()
        prefs.edit().putString(KEY_ID, id).apply()
        return id
    }

    fun sessionId(context: Context, userId: String): String =
        getOrCreate(context) + ":" + userId
}
