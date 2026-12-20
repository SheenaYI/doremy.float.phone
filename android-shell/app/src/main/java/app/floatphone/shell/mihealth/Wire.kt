package app.floatphone.shell.mihealth

import okhttp3.FormBody
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64

internal object Wire {
    private val random = SecureRandom()
    fun b64(bytes: ByteArray): String = Base64.getEncoder().encodeToString(bytes)
    fun decode(value: String): ByteArray = Base64.getDecoder().decode(value)

    fun rc4(key: ByteArray, input: ByteArray): ByteArray {
        val state = IntArray(256) { it }
        var j = 0
        for (i in state.indices) {
            j = (j + state[i] + (key[i % key.size].toInt() and 255)) and 255
            val previous = state[i]
            state[i] = state[j]
            state[j] = previous
        }
        var i = 0
        j = 0
        val output = ByteArray(input.size)
        repeat(1024 + input.size) { offset ->
            i = (i + 1) and 255
            j = (j + state[i]) and 255
            val previous = state[i]
            state[i] = state[j]
            state[j] = previous
            if (offset >= 1024) {
                val index = offset - 1024
                output[index] = (input[index].toInt() xor state[(state[i] + state[j]) and 255]).toByte()
            }
        }
        return output
    }

    private fun sign(path: String, data: String, hash: String?, key: ByteArray): String {
        val suffix = hash?.let { "&rc4_hash__=$it" }.orEmpty()
        val bytes = "POST&$path&data=$data$suffix&${b64(key)}".toByteArray()
        return b64(MessageDigest.getInstance("SHA-1").digest(bytes))
    }

    fun encode(
        path: String,
        json: String,
        secret: ByteArray,
        nonce: ByteArray = ByteBuffer.allocate(12)
            .put(ByteArray(8).also(random::nextBytes))
            .putInt((System.currentTimeMillis() / 60_000).toInt()).array()
    ): Pair<FormBody, ByteArray> {
        val key = MessageDigest.getInstance("SHA-256").digest(secret + nonce)
        val data = b64(rc4(key, json.toByteArray()))
        val hash = b64(rc4(key, sign(path, json, null, key).toByteArray()))
        return FormBody.Builder()
            .add("data", data)
            .add("rc4_hash__", hash)
            .add("signature", sign(path, data, hash, key))
            .add("_nonce", b64(nonce))
            .build() to key
    }
}
