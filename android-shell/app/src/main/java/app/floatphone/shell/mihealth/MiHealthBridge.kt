package app.floatphone.shell.mihealth

import android.content.Context
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate

internal data class MiHealthState(
    val phase: String = "DISCONNECTED",
    val connected: Boolean = false,
    val busy: Boolean = false,
    val error: String? = null,
    val snapshot: MiHealthSnapshot? = null
)

internal data class MiHealthSnapshot(val date: LocalDate, val syncedAt: Instant, val result: SyncResult) {
    fun json(): JSONObject {
        val sleep = result.sleep
        val workouts = result.workouts?.entries.orEmpty()
        return JSONObject()
            .put("schemaVersion", 1)
            .put("source", "xiaomi")
            .put("date", date.toString())
            .put("syncedAt", syncedAt.toEpochMilli())
            .put("steps", result.steps ?: JSONObject.NULL)
            .put("sleep", sleep?.let {
                JSONObject()
                    .put("date", it.end.toLocalDate().toString())
                    .put("start", it.start.toString())
                    .put("end", it.end.toString())
                    .put("minutes", it.asleepMinutes ?: JSONObject.NULL)
            } ?: JSONObject.NULL)
            .put("workouts", JSONArray().apply {
                workouts.take(WORKOUT_LIMIT).forEach {
                    put(JSONObject()
                        .put("date", it.start.toLocalDate().toString())
                        .put("start", it.start.toString())
                        .put("minutes", it.minutes))
                }
            })
            .put("workoutsTruncated", workouts.size > WORKOUT_LIMIT)
    }

    private companion object {
        const val WORKOUT_LIMIT = 200
    }
}

/** Process-local session owner. Mutations run on the main dispatcher; the JS bridge reads a snapshot. */
internal class MiHealthBridge private constructor(context: Context) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val cloud = XiaomiClient()
    private val vault = SessionVault(context)
    private val mutableState = MutableStateFlow(MiHealthState())
    val state = mutableState.asStateFlow()

    private var session: HealthSession? = null
    private var operation: Job? = null
    private var loginOwner: Any? = null

    init {
        scope.launch {
            if (vault.exists()) run("RESTORING") {
                try {
                    withContext(Dispatchers.IO) {
                        val restored = vault.restore()
                        withContext(Dispatchers.Main.immediate) { session = restored }
                    }
                    publish("CONNECTED")
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                    forget("SESSION_RESTORE_FAILED")
                }
            }
        }
    }

    fun snapshotJson(): String {
        val current = state.value
        return JSONObject()
            .put("phase", current.phase)
            .put("connected", current.connected)
            .put("busy", current.busy)
            .put("error", current.error ?: JSONObject.NULL)
            .put("snapshot", current.snapshot?.json() ?: JSONObject.NULL)
            .toString()
    }

    fun connect(owner: Any, persist: Boolean, displayQr: (QrSession?) -> Unit) {
        if (session != null || operation != null) return
        loginOwner = owner
        run("QR_LOADING") {
            var qr: QrSession? = null
            try {
                qr = cloud.start()
                publish("QR_WAITING")
                displayQr(qr)
                val connected = cloud.authenticate(qr) {
                    displayQr(null)
                    publish("EXCHANGING")
                }
                session = connected
                if (persist) {
                    try {
                        withContext(Dispatchers.IO) { vault.save(connected) }
                    } catch (e: CancellationException) {
                        throw e
                    } catch (_: Exception) {
                        publish("CONNECTED", "SESSION_STORAGE_FAILED")
                        return@run
                    }
                }
                publish("CONNECTED")
            } finally {
                qr?.image?.fill(0)
                cloud.clearQr()
                loginOwner = null
                displayQr(null)
            }
        }
    }

    fun cancelLogin(owner: Any) {
        if (loginOwner === owner && session == null) operation?.cancel()
    }

    fun sync() {
        val connected = session ?: return
        run("SYNCING") {
            try {
                val date = LocalDate.now(Samples.CN)
                val result = withContext(Dispatchers.Default) { cloud.read(connected, date) }
                publish("SYNCED", snapshot = MiHealthSnapshot(date, Instant.now(), result))
            } catch (e: Failure) {
                if (e.sessionRejected) forget("SESSION_REJECTED")
                else publish("FAILED", error = e.status)
            }
        }
    }

    fun disconnect() = run("CLEARING") { forget(null) }

    private suspend fun forget(reason: String?) {
        session?.clear()
        session = null
        publish("CLEARING", snapshot = null)
        try {
            withContext(Dispatchers.IO) { vault.clear() }
            publish(if (reason == null) "DISCONNECTED" else "FAILED", reason, snapshot = null)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            publish("FAILED", "SESSION_CLEAR_FAILED", snapshot = null)
        }
    }

    private fun publish(
        phase: String,
        error: String? = null,
        snapshot: MiHealthSnapshot? = mutableState.value.snapshot
    ) {
        mutableState.value = MiHealthState(phase, session != null, operation != null, error, snapshot)
    }

    private fun run(phase: String, action: suspend () -> Unit) {
        if (operation != null) return
        val job = scope.launch(start = CoroutineStart.LAZY) {
            try {
                action()
            } catch (e: CancellationException) {
                publish("CANCELLED")
                throw e
            } catch (e: Failure) {
                publish("FAILED", e.status)
            } catch (_: Exception) {
                publish("FAILED", "FAILED")
            } finally {
                operation = null
                mutableState.value = mutableState.value.copy(busy = false)
            }
        }
        operation = job
        publish(phase)
        job.start()
    }

    companion object {
        @Volatile private var instance: MiHealthBridge? = null

        fun get(context: Context): MiHealthBridge = instance ?: synchronized(this) {
            instance ?: MiHealthBridge(context.applicationContext).also { instance = it }
        }
    }
}
