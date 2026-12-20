package app.floatphone.shell.mihealth

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.security.KeyStore
import java.util.UUID
import javax.crypto.AEADBadTagException

@RunWith(AndroidJUnit4::class)
class SessionVaultDeviceTest {
    @Test fun encryptReopenTamperAndClear() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val suffix = "-test-${UUID.randomUUID()}"
        val path = File(context.noBackupFilesDir, "float-xiaomi-session.v1$suffix")
        val alias = "float-xiaomi-health-session-v1$suffix"
        val vault = SessionVault(context, suffix)
        val fixtures = HealthSession("synthetic secret".toByteArray(), "serviceToken=synthetic")
        try {
            vault.save(fixtures)
            val reopen = SessionVault(context, suffix)
            assertTrue(reopen.exists())
            val stored = path.readBytes()
            assertFalse(stored.decodeToString().contains(fixtures.cookie))
            assertFalse(stored.decodeToString().contains(Wire.b64(fixtures.secret)))
            val recovered = reopen.restore()
            try {
                assertArrayEquals(fixtures.secret, recovered.secret)
                assertEquals(fixtures.cookie, recovered.cookie)
            } finally {
                recovered.clear()
            }
            stored[stored.lastIndex] = (stored.last().toInt() xor 1).toByte()
            path.writeBytes(stored)
            try {
                reopen.restore()
                fail("Modified ciphertext was accepted")
            } catch (_: AEADBadTagException) {
                // Expected authentication failure.
            }
        } finally {
            fixtures.clear()
            vault.clear()
        }
        assertFalse(path.exists())
        val keys = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        assertFalse(keys.containsAlias(alias))
    }
}
