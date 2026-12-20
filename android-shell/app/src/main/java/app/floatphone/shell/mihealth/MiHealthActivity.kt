package app.floatphone.shell.mihealth

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.CheckBox
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/** Native consent and browser handoff. The signed authorization URL never enters the WebView. */
class MiHealthActivity : Activity() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val controller by lazy { MiHealthBridge.get(this) }
    private var qr: QrSession? = null
    private var browserHandoff = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            val padding = (resources.displayMetrics.density * 20).toInt()
            setPadding(padding, padding, padding, padding)
        }
        val status = TextView(this).also(content::addView)
        val image = ImageView(this).apply {
            adjustViewBounds = true
            contentDescription = "小米授权二维码"
            visibility = View.GONE
        }.also(content::addView)
        val save = CheckBox(this).apply { text = "加密记住健康会话" }.also(content::addView)
        val authorize = Button(this).apply {
            text = "连接小米运动健康"
        }.also(content::addView)
        val browser = Button(this).apply {
            text = "在浏览器打开小米授权页"
            visibility = View.GONE
            setOnClickListener { openBrowser() }
        }.also(content::addView)
        val cancel = Button(this).apply {
            text = "取消授权"
            isEnabled = false
            setOnClickListener { controller.cancelLogin(this@MiHealthActivity) }
        }.also(content::addView)
        val done = Button(this).apply { text = "返回健康设置"; setOnClickListener { finish() } }
            .also(content::addView)
        authorize.setOnClickListener {
            AlertDialog.Builder(this)
                .setTitle("连接小米运动健康")
                .setMessage("使用本人中国区小米账号。请在小米官方页面或米家确认账号授权。健康读取使用非官方接口。")
                .setNegativeButton("取消", null)
                .setPositiveButton("继续") { _, _ ->
                    controller.connect(this, save.isChecked) { ticket ->
                        if (isDestroyed) return@connect
                        val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                        val bytes = ticket?.image
                        if (bytes != null) BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
                        val bitmap = if (bytes != null && options.outWidth in 1..1024 && options.outHeight in 1..1024) {
                            BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                        } else null
                        qr = ticket
                        image.setImageBitmap(bitmap)
                        image.visibility = if (bitmap != null) View.VISIBLE else View.GONE
                        browser.visibility = if (ticket?.authorizationPage != null) View.VISIBLE else View.GONE
                        cancel.isEnabled = ticket != null
                    }
                }.show()
        }
        setContentView(ScrollView(this).apply { addView(content) })
        scope.launch {
            controller.state.collect { state ->
                status.text = when (state.phase) {
                    "QR_LOADING" -> "正在获取授权二维码"
                    "QR_WAITING" -> "可在本机浏览器授权，也可以用另一台设备的米家扫码。"
                    "EXCHANGING" -> "已确认授权，正在连接健康服务"
                    "RESTORING" -> "正在恢复会话"
                    "CANCELLED" -> "授权已取消"
                    "FAILED" -> "操作失败（${state.error ?: "FAILED"}）"
                    else -> if (state.connected) "已连接，可以返回健康设置同步。" else "尚未连接"
                }
                if (state.error == "SESSION_STORAGE_FAILED") {
                    status.append("\n加密保存失败，本次会话仍可使用。")
                }
                authorize.isEnabled = !state.busy && !state.connected
                save.isEnabled = authorize.isEnabled
                done.isEnabled = state.phase != "EXCHANGING"
            }
        }
    }

    private fun openBrowser() {
        val page = qr?.takeIf { it.isActive() }?.authorizationPage ?: return
        try {
            browserHandoff = true
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(page.toString())).addCategory(Intent.CATEGORY_BROWSABLE))
        } catch (_: Exception) {
            browserHandoff = false
            AlertDialog.Builder(this)
                .setMessage("无法打开浏览器，请用另一台设备扫码。")
                .setPositiveButton("确定", null).show()
        }
    }

    override fun onResume() {
        super.onResume()
        browserHandoff = false
    }

    override fun onStop() {
        if (!browserHandoff) controller.cancelLogin(this)
        super.onStop()
    }

    override fun onDestroy() {
        controller.cancelLogin(this)
        scope.cancel()
        super.onDestroy()
    }
}
