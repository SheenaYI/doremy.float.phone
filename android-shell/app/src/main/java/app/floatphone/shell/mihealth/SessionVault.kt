package app.floatphone.shell.mihealth

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONObject

internal class SessionVault(context: Context, instance: String = "") {
    private val file = AtomicFile(File(context.noBackupFilesDir, "float-xiaomi-session.v1$instance"))
    private val alias = "float-xiaomi-health-session-v1$instance"

    private fun keyStore() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    fun exists(): Boolean = file.baseFile.exists()

    fun save(session: HealthSession) {
        val key = keyStore().getKey(alias, null) as? SecretKey
            ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
                init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build())
                generateKey()
            }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key)
        val plain = JSONObject()
            .put("secret", Wire.b64(session.secret)).put("cookie", session.cookie)
            .toString().toByteArray()
        try {
            val encrypted = cipher.doFinal(plain)
            val stream = file.startWrite()
            try {
                stream.write(byteArrayOf(1, cipher.iv.size.toByte()))
                stream.write(cipher.iv)
                stream.write(encrypted)
                file.finishWrite(stream)
            } catch (e: Exception) {
                file.failWrite(stream)
                throw e
            }
        } finally {
            plain.fill(0)
        }
    }

    fun restore(): HealthSession {
        val blob = file.readFully()
        require(blob.size in 31..65_536 && blob[0] == 1.toByte() && blob[1] == 12.toByte())
        val key = keyStore().getKey(alias, null) as? SecretKey ?: throw Failure("SESSION_KEY_MISSING")
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, blob, 2, 12))
        val plain = cipher.doFinal(blob, 14, blob.size - 14)
        try {
            val data = JSONObject(plain.decodeToString(throwOnInvalidSequence = true))
            val cookie = data.getString("cookie")
            check(cookie.split("; ").all(XiaomiClient::cookiePair))
            val secret = Wire.decode(data.getString("secret"))
            if (secret.isEmpty() || secret.size > 256) {
                secret.fill(0)
                throw Failure("INVALID_STORED_SESSION")
            }
            return HealthSession(secret, cookie)
        } finally {
            plain.fill(0)
        }
    }

    fun clear() {
        file.delete()
        val store = keyStore()
        if (store.containsAlias(alias)) store.deleteEntry(alias)
        check(!exists())
    }
}
