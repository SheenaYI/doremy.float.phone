package app.floatphone.shell.mihealth

import kotlinx.coroutines.runBlocking
import okhttp3.FormBody
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.security.MessageDigest
import java.time.LocalDate
import java.time.Instant

class MiHealthProtocolTest {
    private val today = LocalDate.of(2026, 12, 20)
    private val secret = "fixture-secret".toByteArray()
    private val png = byteArrayOf(-119, 80, 78, 71, 13, 10, 26, 10)
    private val sessionEndpoint = "https://account.xiaomi.com/sts"
    private fun ts(day: Int, hour: Int, minute: Int = 0) =
        today.withDayOfMonth(day).atTime(hour, minute).toEpochSecond(Samples.CN)

    private fun at(seconds: Long) = Instant.ofEpochSecond(seconds).atOffset(Samples.CN)

    private fun row(time: Long, payload: JSONObject, sid: String = "fixture") =
        JSONObject().put("time", time).put("value", payload.toString())
            .put("zone_offset", 28800).put("sid", sid)

    private fun steps(day: Int, hour: Int, count: Int, sid: String = "fixture", minute: Int = 0) =
        row(ts(day, hour, minute), JSONObject().put("steps", count), sid)

    private fun sleep(start: Long, end: Long, extras: JSONObject = JSONObject()) =
        row(end, extras.put("bedtime", start).put("wake_up_time", end))

    private fun workout(start: Long, duration: Int) = row(start, JSONObject().put("duration", duration))

    private fun page(field: String = "data_list", rows: List<JSONObject> = emptyList(), more: Any = false) =
        JSONObject().put(field, JSONArray(rows)).put("has_more", more)

    private fun fails(code: String, action: () -> Unit) {
        assertEquals(code, assertThrows(Failure::class.java, action).status)
    }

    @Test fun rc4Reference() {
        val bytes = Wire.rc4(ByteArray(32) { (it + 1).toByte() }, ByteArray(16))
        assertEquals("7fec5bfd9f9b89ce6548309092d7e958", bytes.joinToString("") { "%02x".format(it) })
    }

    @Test fun pythonVector() {
        val (form, key) = Wire.encode("/app/v1/data/get_fitness_data_by_time", """{"key":"steps"}""",
            "synthetic".toByteArray(), ByteArray(12))
        val fields = (0 until form.size).associate { form.name(it) to form.value(it) }
        assertEquals(mapOf(
            "data" to "XHc6G5SJeb3xHZPzpHXW",
            "rc4_hash__" to "amUbHbjydaq0JrPS5GXvuSfoNSOhuH+9ci7/tQ==",
            "signature" to "Lw6F3idp64D0+m1zomVBo8B8PbQ=",
            "_nonce" to "AAAAAAAAAAAAAAAA"
        ), fields)
        assertEquals("c2bf64cc7b0f69d7e09fa16e1fc6ac428f256167591d720e999491ac9ad641e0",
            key.joinToString("") { "%02x".format(it) })
    }

    @Test fun hostAllowed() { assertEquals("hlth.io.mi.com", XiaomiClient.provider("https://hlth.io.mi.com").host) }
    @Test fun lookalikeHostRejected() = fails("ENDPOINT_NOT_ALLOWED") {
        XiaomiClient.provider("https://account.xiaomi.com.invalid/path")
    }
    @Test fun cleartextRejected() = fails("ENDPOINT_NOT_ALLOWED") { XiaomiClient.provider("http://account.xiaomi.com") }
    @Test fun embeddedCredentialsRejected() = fails("ENDPOINT_NOT_ALLOWED") {
        XiaomiClient.provider("https://user:password@account.xiaomi.com")
    }
    @Test fun nonstandardPortRejected() = fails("ENDPOINT_NOT_ALLOWED") {
        XiaomiClient.provider("https://account.xiaomi.com:444")
    }
    @Test fun cookieInjectionRejected() {
        assertFalse(XiaomiClient.cookieValue("token; unexpected=value"))
        assertFalse(XiaomiClient.cookiePair("token=x\r\nOther: value"))
    }

    @Test fun stepsDedupByHalfHourAndDevice() {
        val rows = listOf(steps(20, 8, 100, "a"), steps(20, 8, 100, "a"),
            steps(20, 8, 50, "a", 15), steps(20, 8, 120, "b"), steps(19, 8, 999))
        assertEquals(150L, Samples.steps(rows, today))
    }
    @Test fun zeroStepsIsARecord() { assertEquals(0L, Samples.steps(listOf(steps(20, 8, 0)), today)) }
    @Test fun missingStepsIsNull() { assertNull(Samples.steps(emptyList(), today)) }
    @Test fun invalidStepCount() = fails("INVALID_STEP_COUNT") {
        Samples.steps(listOf(row(ts(20, 8), JSONObject().put("steps", 0.5))), today)
    }
    @Test fun sleepWithoutAwakeIsOnlySpan() {
        assertEquals(SleepSample(480, null, at(ts(19, 23)), at(ts(20, 7))), Samples.sleep(listOf(sleep(ts(19, 23), ts(20, 7))), today))
    }
    @Test fun sleepSubtractsKnownAwake() {
        val sample = sleep(ts(19, 23), ts(20, 7), JSONObject().put("awake_duration", 15))
        assertEquals(SleepSample(480, 465, at(ts(19, 23)), at(ts(20, 7))), Samples.sleep(listOf(sample), today))
    }
    @Test fun completeSleepPartition() {
        val start = ts(19, 23)
        val end = ts(20, 7)
        val segments = JSONArray().put(JSONObject().put("start_time", start)
            .put("end_time", start + 3600).put("state", 5))
            .put(JSONObject().put("start_time", start + 3600).put("end_time", end).put("state", 3))
        assertEquals(SleepSample(480, 420, at(start), at(end)),
            Samples.sleep(listOf(sleep(start, end, JSONObject().put("items", segments))), today))
    }
    @Test fun napIsExcluded() {
        assertNull(Samples.sleep(listOf(sleep(ts(19, 23), ts(20, 7), JSONObject().put("is_nap", true))), today))
    }
    @Test fun longestSleepWins() {
        assertEquals(480L, Samples.sleep(listOf(sleep(ts(19, 23), ts(20, 7)),
            sleep(ts(20, 4), ts(20, 7))), today)?.spanMinutes)
    }
    @Test fun workoutsDedupAndWindow() {
        val record = workout(ts(19, 8), 60)
        assertEquals(WorkoutSample(listOf(WorkoutEntry(at(ts(19, 8)), 1))),
            Samples.workouts(listOf(record, record, workout(ts(13, 8), 300)), today))
    }
    @Test fun workoutMillisecondsAndMissingDuration() {
        val start = ts(14, 1)
        val record = row(start, JSONObject().put("start_time", start * 1000)
            .put("end_time", (start + 180) * 1000))
        assertEquals(WorkoutSample(listOf(WorkoutEntry(at(start), 3))), Samples.workouts(listOf(record), today))
    }
    @Test fun workoutMissingEndAndDuration() {
        assertNull(Samples.workouts(listOf(row(ts(19, 8), JSONObject())), today))
    }
    @Test fun statusOnly() {
        assertEquals(listOf("STEPS_DATA_RECEIVED", "SLEEP_NO_DATA", "WORKOUTS_NO_DATA", "READ_OK_WITH_EMPTY"),
            SyncResult(123456, null, null).statuses())
    }
    @Test fun pagingFollowsStringifiedCursor() = runBlocking {
        val cursors = mutableListOf<String?>()
        val rows = XiaomiClient.pages("data_list") { cursor ->
            cursors.add(cursor)
            page(rows = listOf(steps(20, 8, 0)), more = cursor == null).put("next_key", 7)
        }
        assertEquals(listOf(null, "7"), cursors)
        assertEquals(2, rows.size)
    }
    @Test fun emptyTerminalPageAccepted() = runBlocking {
        assertTrue(XiaomiClient.pages("data_list") { page() }.isEmpty())
    }
    @Test fun missingEnvelopeRejected() = fails("INVALID_PAGE") {
        runBlocking { XiaomiClient.pages("data_list") { JSONObject() } }
    }
    @Test fun cursorLoopRejected() = fails("CURSOR_LOOP") {
        runBlocking { XiaomiClient.pages("data_list") { page(more = true).put("next_key", "same") } }
    }
    @Test fun missingCursorRejected() = fails("MISSING_CURSOR") {
        runBlocking { XiaomiClient.pages("data_list") { page(more = true) } }
    }
    @Test fun paginationMarkerMustBeExplicit() = fails("INVALID_PAGINATION") {
        runBlocking { XiaomiClient.pages("data_list") { page(more = "false") } }
    }

    private fun synthetic(
        qrImage: ByteArray = png,
        pollBody: String = """{"code":0,"userId":"123","passToken":"fixture"}""",
        forcedStatus: Int? = null,
        seen: (String) -> Unit = {}
    ): XiaomiClient {
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            val path = request.url.encodedPath
            seen(path)
            val builder = Response.Builder().request(request).protocol(Protocol.HTTP_1_1)
                .code(forcedStatus ?: 200).message("fixture")
            val bytes = when (path) {
                "/longPolling/loginUrl" -> {
                    check(request.url.queryParameter("qs") == "%3Fsid%3Dxiaomiio%26_json%3Dtrue")
                    """{"qr":"https://account.xiaomi.com/image","lp":"https://account.xiaomi.com/poll","loginUrl":"https://c3.account.xiaomi.com/fixture","timeout":300}""".toByteArray()
                }
                "/image" -> qrImage
                "/poll" -> pollBody.toByteArray()
                "/pass/serviceLogin" -> {
                    check(request.header("Cookie") == "userId=123; passToken=fixture")
                    JSONObject().put("userId", "123").put("passToken", "fixture")
                        .put("ssecurity", Wire.b64(secret)).put("location", sessionEndpoint).toString().toByteArray()
                }
                "/sts" -> {
                    check(request.header("Cookie") == null)
                    builder.header("Set-Cookie", "serviceToken=fixture; Secure; HttpOnly")
                    byteArrayOf()
                }
                else -> {
                    check(request.url.host == "hlth.io.mi.com")
                    check(request.header("Cookie") == "serviceToken=fixture")
                    val form = request.body as FormBody
                    val fields = (0 until form.size).associate { form.name(it) to form.value(it) }
                    val key = MessageDigest.getInstance("SHA-256").digest(secret + Wire.decode(fields.getValue("_nonce")))
                    val payload = JSONObject(Wire.rc4(key, Wire.decode(fields.getValue("data"))).decodeToString())
                    val reencoded = Wire.encode(path, payload.toString(), secret, Wire.decode(fields.getValue("_nonce"))).first
                    check(reencoded.value(2) == fields.getValue("signature"))
                    val (field, rows) = when (payload.optString("key")) {
                        "sleep" -> "data_list" to listOf(sleep(ts(19, 23), ts(20, 7)))
                        "steps" -> "data_list" to listOf(steps(20, 8, 123))
                        else -> {
                            check(path == "/app/v1/data/get_sport_records_by_time")
                            check(payload.getLong("start_time") == ts(14, 0) && payload.getInt("limit") == 50)
                            "sport_records" to listOf(workout(ts(19, 8), 60))
                        }
                    }
                    val body = JSONObject().put("code", 0).put("result", page(field, rows))
                    Wire.b64(Wire.rc4(key, body.toString().toByteArray())).toByteArray()
                }
            }
            builder.body(bytes.toResponseBody()).build()
        }.build()
        return XiaomiClient(client)
    }

    @Test fun syntheticFullFlow() = runBlocking {
        val client = synthetic()
        val ticket = client.start()
        assertEquals("c3.account.xiaomi.com", ticket.authorizationPage?.host)
        var confirmed = false
        val session = client.authenticate(ticket) { confirmed = true }
        assertTrue(confirmed)
        assertEquals("READ_OK", client.read(session, today).statuses().last())
        session.clear()
        assertTrue(session.secret.all { it == 0.toByte() })
    }
    @Test fun badPngRejected() = fails("INVALID_QR_IMAGE") {
        runBlocking { synthetic(qrImage = byteArrayOf(0)).start() }
    }
    @Test fun missingTokenRejected() = fails("QR_INCOMPLETE") {
        runBlocking {
            val client = synthetic(pollBody = """{"code":0,"userId":"123"}""")
            client.authenticate(client.start()) { fail("Unexpected confirmation") }
        }
    }
    @Test fun expiredQrDoesNotPoll() = fails("QR_EXPIRED") {
        runBlocking {
            val client = synthetic()
            val ticket = client.start()
            client.authenticate(QrSession(ticket.poll, ticket.image, Long.MIN_VALUE)) { fail() }
        }
    }
    @Test fun redirectsStop() = fails("HTTP_302") { runBlocking { synthetic(forcedStatus = 302).start() } }
    @Test fun rateLimitStops() {
        var calls = 0
        fails("HTTP_429") { runBlocking { synthetic(forcedStatus = 429, seen = { calls++ }).start() } }
        assertEquals(1, calls)
    }

    @Test fun unauthorizedAndForbiddenStop() {
        for (status in listOf(401, 403)) {
            var calls = 0
            fails("HTTP_$status") { runBlocking { synthetic(forcedStatus = status, seen = { calls++ }).start() } }
            assertEquals(1, calls)
        }
    }

    @Test fun invalidProviderPollStopsBeforeImage() {
        val responses = mutableListOf<String>()
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            responses.add(request.url.encodedPath)
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(200)
                .message("fixture").body(
                    """{"qr":"https://account.xiaomi.com/image","lp":"https://example.invalid/poll"}""".toResponseBody()
                ).build()
        }.build()
        fails("ENDPOINT_NOT_ALLOWED") { runBlocking { XiaomiClient(http).start() } }
        assertEquals(listOf("/longPolling/loginUrl"), responses)
    }

    @Test fun malformedRecordInPageFails() = fails("INVALID_PAGE") {
        runBlocking { XiaomiClient.pages("data_list") { page(rows = listOf(JSONObject())) } }
    }

    @Test fun authorizationPageRestrictedToAccountHosts() {
        assertNotNull(XiaomiClient.authorizationPage("https://c3.account.xiaomi.com/fixture"))
        for (url in listOf("https://hlth.io.mi.com/fixture", "https://account.xiaomi.com.example.org",
            "http://account.xiaomi.com", "https://user@account.xiaomi.com", "mihome://callback")) {
            assertNull(XiaomiClient.authorizationPage(url))
        }
    }

    @Test fun ownerSnapshotKeepsZeroAndOmitsSessionFields() {
        val snapshot = MiHealthSnapshot(today, Instant.ofEpochSecond(ts(20, 12)),
            SyncResult(0, SleepSample(1, null, at(ts(20, 5)), at(ts(20, 5, 1))), null)).json()
        assertEquals(0L, snapshot.getLong("steps"))
        assertTrue(snapshot.getJSONObject("sleep").isNull("minutes"))
        assertEquals(0, snapshot.getJSONArray("workouts").length())
        assertEquals(setOf("schemaVersion", "source", "date", "syncedAt", "steps", "sleep", "workouts", "workoutsTruncated"),
            snapshot.keys().asSequence().toSet())
    }

    @Test fun onlyAuthenticationRejectionInvalidatesSession() {
        assertTrue(Failure("HTTP_401").sessionRejected)
        assertTrue(Failure("HTTP_403").sessionRejected)
        assertFalse(Failure("HTTP_429").sessionRejected)
        assertFalse(Failure("NETWORK_ERROR").sessionRejected)
        assertFalse(Failure("HEALTH_API_REJECTED").sessionRejected)
    }

    @Test fun workoutsOrderedNewestFirst() {
        val earlier = workout(ts(19, 8), 60)
        val later = workout(ts(20, 8), 120)
        assertEquals(
            listOf(WorkoutEntry(at(ts(20, 8)), 2), WorkoutEntry(at(ts(19, 8)), 1)),
            Samples.workouts(listOf(earlier, later), today)?.entries
        )
    }
}
