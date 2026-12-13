package io.github.moonleeeaf.lingcat.ui.screens.chat

/** 跨会话搜索结果需要打开会话后定位的消息。 */
object ChatNavigationTarget {
    private var chatId: String? = null
    private var messageId: Int? = null

    fun set(targetChatId: String, targetMessageId: Int) {
        chatId = targetChatId
        messageId = targetMessageId
    }

    fun consume(targetChatId: String): Int? {
        if (chatId != targetChatId) return null
        val target = messageId
        chatId = null
        messageId = null
        return target
    }
}
