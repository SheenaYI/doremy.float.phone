package app.floatphone.shell.mihealth

import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.Call
import okhttp3.Callback
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.Headers
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.Proxy
import java.time.LocalDate
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

internal class Failure(val status: String) : Exception(status) {
    val sessionRejected: Boolean get() = status == "HTTP_401" || status == "HTTP_403"
}
internal class HealthSession(val secret: ByteArray, val cookie: String) {
    fun clear() = secret.fill(0)
}
internal class QrSession(
    val poll: HttpUrl,
    val image: ByteArray,
    val deadline: Long,
    val authorizationPage: HttpUrl? = null
) {
    fun isActive() = System.nanoTime() / 1_000_000 < deadline
}

internal class XiaomiClient(baseClient: OkHttpClient = OkHttpClient()) {
    private val cookies = QrCookies()
    private val client = baseClient.newBuilder().proxy(Proxy.NO_PROXY)
        .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
        .callTimeout(20, TimeUnit.SECONDS).cache(null).cookieJar(CookieJar.NO_COOKIES)
        .addInterceptor { chain ->
            chain.proceed(chain.request().newBuilder().header("User-Agent", USER_AGENT).build())
        }.build()
    private val qrClient = client.newBuilder().cookieJar(cookies).build()

    private class QrCookies : CookieJar {
        private val entries = mutableListOf<Cookie>()
        @Synchronized override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
            for (cookie in cookies) {
                entries.removeAll { it.name == cookie.name && it.domain == cookie.domain && it.path == cookie.path }
                if (cookie.expiresAt > System.currentTimeMillis()) entries.add(cookie)
            }
        }
        @Synchronized override fun loadForRequest(url: HttpUrl): List<Cookie> {
            entries.removeAll { it.expiresAt <= System.currentTimeMillis() }
            return entries.filter { it.matches(url) }
        }
        @Synchronized fun clear() = entries.clear()
    }

    private class Body(val bytes: ByteArray, val headers: Headers)
    private suspend fun request(
        request: Request,
        maxBytes: Int,
        http: OkHttpClient = client,
        budgetMillis: Long = 20_000
    ): Body = suspendCancellableCoroutine { continuation ->
        val call = http.newCall(request)
        call.timeout().timeout(budgetMillis, TimeUnit.MILLISECONDS)
        continuation.invokeOnCancellation { call.cancel() }
        call.enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                continuation.resumeWithException(Failure("NETWORK_ERROR"))
            }
            override fun onResponse(call: Call, response: Response) {
                try {
                    val body = response.use {
                        if (it.code != 200) throw Failure("HTTP_${it.code}")
                        val stream = it.body?.byteStream() ?: throw Failure("EMPTY_BODY")
                        val buffer = ByteArray(8192)
                        val output = ByteArrayOutputStream()
                        while (true) {
                            val size = stream.read(buffer)
                            if (size < 0) break
                            if (output.size() + size > maxBytes) throw Failure("RESPONSE_TOO_LARGE")
                            output.write(buffer, 0, size)
                        }
                        Body(output.toByteArray(), it.headers)
                    }
                    continuation.resume(body)
                } catch (e: Exception) {
                    continuation.resumeWithException(if (e is Failure) e else Failure("NETWORK_ERROR"))
                }
            }
        })
    }

    fun clearQr() = cookies.clear()

    suspend fun start(): QrSession {
        clearQr()
        val start = now()
        val url = "https://account.xiaomi.com/longPolling/loginUrl".toHttpUrl().newBuilder()
            .addQueryParameter("_qrsize", "480")
            .addQueryParameter("qs", "%3Fsid%3Dxiaomiio%26_json%3Dtrue")
            .addQueryParameter("callback", "https://sts.api.io.mi.com/sts")
            .addQueryParameter("_hasLogo", "false").addQueryParameter("sid", "xiaomiio")
            .addQueryParameter("serviceParam", "").addQueryParameter("_locale", "zh_CN")
            .addQueryParameter("_dc", System.currentTimeMillis().toString()).build()
        val login = qrGet(url)
        val data = json(login.bytes)
        val ttl = data.optLong("timeout", 300).let { if (it == 0L) 300 else it }.coerceAtMost(300)
        val deadline = start + ttl.coerceAtLeast(0) * 1000
        val poll = provider(data.optString("lp"))
        val image = provider(data.optString("qr"))
        val authorizationPage = (data.opt("loginUrl") as? String)?.takeIf { it.isNotBlank() }
            ?.let(::authorizationPage)
        val png = qrGet(image).bytes
        if (!png.take(8).toByteArray().contentEquals(byteArrayOf(-119, 80, 78, 71, 13, 10, 26, 10))) {
            throw Failure("INVALID_QR_IMAGE")
        }
        if (now() >= deadline) throw Failure("QR_EXPIRED")
        return QrSession(poll, png, deadline, authorizationPage)
    }

    private suspend fun qrGet(url: HttpUrl, budget: Long = 15_000) =
        request(Request.Builder().url(url).build(), 2 * 1024 * 1024, qrClient, budget)

    suspend fun authenticate(qr: QrSession, onConfirmed: () -> Unit): HealthSession {
        var errors = 0
        while (now() < qr.deadline) {
            val response = try {
                qrGet(qr.poll, (qr.deadline - now()).coerceIn(1, 15_000))
            } catch (failure: Failure) {
                if (failure.status != "NETWORK_ERROR" && !failure.status.startsWith("HTTP_5")) throw failure
                if (++errors >= 3) throw Failure("QR_NETWORK_ERROR")
                delay((qr.deadline - now()).coerceIn(0, errors * 3000L))
                continue
            }
            if (now() >= qr.deadline) break
            errors = 0
            val body = json(response.bytes)
            val uid = when (val value = body.opt("userId")) {
                is String, is Number -> value.toString()
                else -> ""
            }
            if (body.opt("code") == 0 && uid.isNotEmpty() && uid != "0") {
                val token = body.opt("passToken") as? String
                if (token.isNullOrEmpty()) throw Failure("QR_INCOMPLETE")
                onConfirmed()
                return exchange(uid, token)
            }
            delay((qr.deadline - now()).coerceIn(0, 2000))
        }
        throw Failure("QR_EXPIRED")
    }

    private suspend fun exchange(uid: String, token: String): HealthSession {
        if (!cookieValue(uid) || !cookieValue(token)) throw Failure("INVALID_LOGIN_FIELD")
        val first = Request.Builder()
            .url("https://account.xiaomi.com/pass/serviceLogin?_json=true&sid=miothealth")
            .header("Cookie", "userId=$uid; passToken=$token").build()
        val data = json(request(first, MAX_BYTES).bytes)
        if (data.optString("userId") != uid || (data.opt("passToken") as? String).isNullOrEmpty() ||
            (data.has("code") && data.opt("code") != 0)) throw Failure("HEALTH_LOGIN_INCOMPLETE")
        val secret = try { Wire.decode(data.optString("ssecurity")) }
        catch (_: IllegalArgumentException) { throw Failure("HEALTH_LOGIN_INCOMPLETE") }
        try {
            if (secret.isEmpty() || secret.size > 256) throw Failure("HEALTH_LOGIN_INCOMPLETE")
            val target = provider(data.optString("location"))
            val response = request(Request.Builder().url(target).build(), MAX_BYTES)
            val cookies = response.headers.values("Set-Cookie").map { it.substringBefore(';') }
            if (cookies.isEmpty() || cookies.any { !cookiePair(it) }) throw Failure("HEALTH_SESSION_MISSING")
            return HealthSession(secret.copyOf(), cookies.joinToString("; "))
        } finally {
            secret.fill(0)
        }
    }

    suspend fun read(session: HealthSession, today: LocalDate): SyncResult {
        val recent = today.minusDays(1)
        val steps = Samples.steps(fetch(session, DataKind.STEPS, recent, today), today)
        val sleep = Samples.sleep(fetch(session, DataKind.SLEEP, recent, today), today)
        val workouts = Samples.workouts(fetch(session, DataKind.WORKOUTS, today.minusDays(6), today), today)
        return SyncResult(steps, sleep, workouts)
    }

    private suspend fun fetch(session: HealthSession, kind: DataKind, start: LocalDate, end: LocalDate): List<JSONObject> {
        val payload = JSONObject()
            .put("start_time", start.atStartOfDay(Samples.CN).toEpochSecond())
            .put("end_time", end.plusDays(1).atStartOfDay(Samples.CN).toEpochSecond() - 1)
        if (kind == DataKind.WORKOUTS) payload.put("limit", 50) else payload.put("key", kind.key)
        return pages(kind.field) { cursor ->
            if (cursor != null) payload.put("next_key", cursor)
            val (form, key) = Wire.encode(kind.path, payload.toString(), session.secret)
            try {
                val request = Request.Builder().url("https://hlth.io.mi.com${kind.path}")
                    .header("Cookie", session.cookie).post(form).build()
                val response = request(request, MAX_BYTES)
                val decoded = try { Wire.rc4(key, Wire.decode(response.bytes.decodeToString().trim())) }
                catch (_: IllegalArgumentException) { throw Failure("INVALID_HEALTH_RESPONSE") }
                val body = json(decoded, "INVALID_HEALTH_RESPONSE")
                if (body.opt("code") != 0) throw Failure("HEALTH_API_REJECTED")
                body.optJSONObject("result") ?: throw Failure("MISSING_RESULT")
            } finally {
                key.fill(0)
            }
        }
    }

    private enum class DataKind(val key: String, val path: String, val field: String) {
        STEPS("steps", FITNESS, "data_list"),
        SLEEP("sleep", FITNESS, "data_list"),
        WORKOUTS("workouts", "/app/v1/data/get_sport_records_by_time", "sport_records")
    }

    companion object {
        private const val USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        private const val FITNESS = "/app/v1/data/get_fitness_data_by_time"
        private const val MAX_BYTES = 8 * 1024 * 1024
        private fun now() = System.nanoTime() / 1_000_000
        internal fun cookieValue(value: String) = value.isNotEmpty() &&
            value.all { it.code in 33..126 && it != ';' && it != ',' }
        internal fun cookiePair(value: String): Boolean {
            val name = value.substringBefore('=')
            return '=' in value && name.matches(Regex("[!#$%&'*+.^_`|~0-9A-Za-z-]+")) &&
                cookieValue(value.substringAfter('='))
        }
        internal fun provider(raw: String): HttpUrl {
            val url = try { raw.toHttpUrl() } catch (_: IllegalArgumentException) {
                throw Failure("ENDPOINT_NOT_ALLOWED")
            }
            val allowed = listOf("xiaomi.com", "io.mi.com")
            if (!url.isHttps || url.port != 443 || url.username.isNotEmpty() || url.password.isNotEmpty() ||
                allowed.none { url.host == it || url.host.endsWith(".$it") }) throw Failure("ENDPOINT_NOT_ALLOWED")
            return url
        }
        internal fun authorizationPage(raw: String): HttpUrl? {
            val url = try { provider(raw) } catch (_: Failure) { return null }
            return url.takeIf { it.host == "account.xiaomi.com" || it.host.endsWith(".account.xiaomi.com") }
        }

        private fun json(bytes: ByteArray, status: String = "INVALID_RESPONSE") = try {
            JSONObject(bytes.decodeToString(throwOnInvalidSequence = true).removePrefix("&&&START&&&"))
        } catch (_: Exception) { throw Failure(status) }

        internal suspend fun pages(field: String, fetch: suspend (String?) -> JSONObject): List<JSONObject> {
            val rows = mutableListOf<JSONObject>()
            val seen = mutableSetOf<String>()
            var cursor: String? = null
            repeat(30) {
                val result = fetch(cursor)
                val batch = result.optJSONArray(field) ?: throw Failure("INVALID_PAGE")
                if (rows.size + batch.length() > 10_000) throw Failure("ROW_LIMIT")
                for (index in 0 until batch.length()) {
                    val row = batch.optJSONObject(index) ?: throw Failure("INVALID_PAGE")
                    if (!row.has("time") || !row.has("value")) throw Failure("INVALID_PAGE")
                    rows.add(row)
                }
                when (result.opt("has_more")) {
                    false, 0 -> return rows
                    true, 1 -> Unit
                    else -> throw Failure("INVALID_PAGINATION")
                }
                val next = when (val value = result.opt("next_key")) {
                    is String -> value.takeIf { it.isNotBlank() }
                    is Int, is Long -> value.toString()
                    else -> null
                } ?: throw Failure("MISSING_CURSOR")
                if (!seen.add(next)) throw Failure("CURSOR_LOOP")
                cursor = next
            }
            throw Failure("PAGE_LIMIT")
        }
    }
}
