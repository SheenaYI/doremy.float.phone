package app.floatphone.shell.mihealth

import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneOffset

internal class SyncResult(val steps: Long?, val sleep: SleepSample?, val workouts: WorkoutSample?) {
    fun statuses(): List<String> {
        val available = listOf("STEPS" to steps, "SLEEP" to sleep, "WORKOUTS" to workouts)
        return available.map { (name, data) -> name + if (data == null) "_NO_DATA" else "_DATA_RECEIVED" } +
            if (available.any { it.second == null }) "READ_OK_WITH_EMPTY" else "READ_OK"
    }
}

internal data class SleepSample(
    val spanMinutes: Long,
    val asleepMinutes: Long?,
    val start: OffsetDateTime,
    val end: OffsetDateTime
)
internal data class WorkoutEntry(val start: OffsetDateTime, val minutes: Long)
internal data class WorkoutSample(val entries: List<WorkoutEntry>)

internal object Samples {
    val CN: ZoneOffset = ZoneOffset.ofHours(8)

    private fun JSONObject.field(name: String): Any? = opt(name).takeUnless { it == JSONObject.NULL || it == "" }
    private fun JSONObject.value(): JSONObject = when (val value = field("value")) {
        is JSONObject -> value
        is String -> try { JSONObject(value) } catch (_: Exception) { throw Failure("INVALID_RECORD") }
        else -> throw Failure("INVALID_RECORD")
    }

    private fun number(value: Any?): Double? {
        if (value == null) return null
        val n = when (value) {
            is Number -> value.toDouble()
            is String -> value.toDoubleOrNull()
            else -> null
        }
        if (n == null || !n.isFinite() || n < 0) throw Failure("INVALID_NUMBER")
        return n
    }

    private fun stamp(value: Any?, workout: Boolean = false): Long {
        val n = number(value) ?: throw Failure("INVALID_TIMESTAMP")
        val seconds = if (workout && n in 1e12..4102444800000.0) n / 1000 else n
        if (seconds < 1 || seconds > 4102444800L) throw Failure("INVALID_TIMESTAMP")
        return seconds.toLong()
    }

    private fun zone(row: JSONObject, default: ZoneOffset = CN): ZoneOffset {
        if (!row.has("zone_offset")) return default
        val value = row.field("zone_offset") ?: return ZoneOffset.UTC
        return try { ZoneOffset.ofTotalSeconds(value.toString().toInt()) }
        catch (_: Exception) { throw Failure("INVALID_TIMEZONE") }
    }

    private fun at(seconds: Long, zone: ZoneOffset): OffsetDateTime =
        Instant.ofEpochSecond(seconds).atOffset(zone)

    fun steps(rows: List<JSONObject>, today: LocalDate): Long? {
        val buckets = mutableMapOf<Long, MutableMap<String, Long>>()
        val seen = mutableSetOf<Triple<Long, String, Long>>()
        for (row in rows) {
            val payload = row.value()
            val time = stamp(payload.field("time") ?: row.field("time"))
            val offset = zone(row)
            if (at(time, offset).toLocalDate() != today) continue
            val count = number(payload.field("steps")) ?: continue
            if (count % 1 != 0.0 || count >= Long.MAX_VALUE.toDouble()) throw Failure("INVALID_STEP_COUNT")
            val source = row.field("sid")?.toString().orEmpty()
            val n = count.toLong()
            if (!seen.add(Triple(time, source, n))) continue
            val sources = buckets.getOrPut((time + offset.totalSeconds) / 1800) { mutableMapOf() }
            sources[source] = Math.addExact(sources[source] ?: 0, n)
        }
        if (buckets.isEmpty()) return null
        return buckets.values.fold(0L) { total, sources -> Math.addExact(total, sources.values.max()) }
    }

    private data class Stage(val start: Long, val end: Long, val state: Int)

    private fun sleepStages(payload: JSONObject, start: Long, end: Long): Long? {
        val items = payload.optJSONArray("items") ?: return null
        if (items.length() == 0) return null
        val stages = mutableListOf<Stage>()
        for (index in 0 until items.length()) {
            val item = items.optJSONObject(index) ?: throw Failure("INVALID_SLEEP_STAGE")
            val a = stamp(item.field("start_time"))
            val b = stamp(item.field("end_time"))
            val state = item.optString("state").toIntOrNull()
            if (state == null || state !in 2..5 || a >= b) return null
            stages.add(Stage(a, b, state))
        }
        var cursor = start
        var asleep = 0L
        for (stage in stages.sortedBy { it.start }) {
            if (stage.start != cursor) return null
            cursor = stage.end
            if (stage.state != 5) asleep += stage.end - stage.start
        }
        return if (cursor == end) asleep / 60 else null
    }

    fun sleep(rows: List<JSONObject>, today: LocalDate): SleepSample? {
        var best: SleepSample? = null
        for (row in rows) {
            val payload = row.value()
            val nap = payload.field("is_nap")
            if (nap.toString().lowercase() in setOf("1", "true", "yes")) continue
            val a = payload.field("bedtime") ?: payload.field("device_bedtime")
                ?: payload.field("bed_timestamp") ?: continue
            val b = payload.field("wake_up_time") ?: payload.field("device_wake_up_time")
                ?: payload.field("out_bed_timestamp") ?: row.field("time") ?: continue
            val start = stamp(a)
            val end = stamp(b)
            if (end <= start) continue
            val offset = zone(row)
            val from = at(start, offset)
            val until = at(end, offset)
            if (until.toLocalDate() != today) continue
            if (!(from.toLocalDate() == today.minusDays(1) && from.hour >= 18 ||
                    from.toLocalDate() == today && from.hour < 6)) continue
            val span = (end - start) / 60
            if (span > 1440) throw Failure("INVALID_SLEEP_SPAN")
            val totals = listOf("sleep_deep_duration", "sleep_light_duration", "sleep_rem_duration")
                .mapNotNull { number(payload.field(it)) }
            if (nap == null && (payload.optJSONArray("items")?.length() ?: 0) == 0 &&
                span < 180 && totals.isNotEmpty() && totals.sum() == 0.0) continue
            val asleep = sleepStages(payload, start, end) ?: number(
                payload.field("awake_duration") ?: payload.field("sleep_awake_duration")
            )?.let { span - it.coerceAtMost(span.toDouble()).toLong() }
            if (best == null || span > best.spanMinutes) best = SleepSample(span, asleep, from, until)
        }
        return best
    }

    fun workouts(rows: List<JSONObject>, today: LocalDate): WorkoutSample? {
        val seen = mutableSetOf<Triple<Long, Long, Long>>()
        val entries = mutableListOf<WorkoutEntry>()
        for (row in rows) {
            val payload = row.value()
            val rawStart = payload.field("start_time") ?: row.field("time") ?: continue
            val start = stamp(rawStart, workout = true)
            val startAt = at(start, zone(row, ZoneOffset.UTC))
            val date = startAt.toLocalDate()
            if (date.isBefore(today.minusDays(6)) || date.isAfter(today)) continue
            val duration = number(payload.field("duration"))
            val end = payload.field("end_time")?.let { stamp(it, workout = true) }
                ?: duration?.let { Math.addExact(start, it.toLong()) } ?: continue
            if (end < start) throw Failure("INVALID_WORKOUT_SPAN")
            val minutes = ((duration ?: 0.0) / 60).toLong().takeIf { it > 0 } ?: (end - start) / 60
            if (seen.add(Triple(start, end, minutes))) entries.add(WorkoutEntry(startAt, minutes))
        }
        return if (entries.isEmpty()) null else WorkoutSample(entries.sortedByDescending { it.start.toInstant() })
    }
}
