package br.com.conectasaudevc.tv

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.graphics.Bitmap
import android.net.ConnectivityManager
import android.net.Network
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast

/** Uma tela só: a página /tv do Conecta em tela cheia. O app cuida do que a página não consegue:
 * voz, abrir sem internet, guardar a TV conectada e o menu do controle remoto. */
class MainActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var status: TextView
    private lateinit var speaker: Speaker
    private val main = Handler(Looper.getMainLooper())
    private val retry = Runnable { load() }
    private var failures = 0
    private var failed = false
    private var menu: AlertDialog? = null

    private val prefs by lazy { getSharedPreferences("tv", MODE_PRIVATE) }
    private val server get() = prefs.getString("server", null) ?: Endpoint.DEFAULT_SERVER
    private val clinic get() = prefs.getString("clinic", null).orEmpty()

    private val network = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(n: Network) { main.post { if (failed) load() } }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        speaker = Speaker(this) { id -> main.post { if (!isDestroyed) web.evaluateJavascript("window.__tvSpoken&&window.__tvSpoken('$id')", null) } }

        web = WebView(this).apply {
            setBackgroundColor(getColor(R.color.fundo))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false // gongo e vídeo sem toque
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.textZoom = 100
            addJavascriptInterface(Bridge(), "ConectaTV")
            webViewClient = Client()
        }
        status = TextView(this).apply {
            setBackgroundColor(getColor(R.color.fundo))
            setTextColor(0xFFCBD5E1.toInt())
            textSize = 24f
            gravity = Gravity.CENTER
            visibility = View.GONE
        }
        setContentView(FrameLayout(this).apply { addView(web); addView(status) })
        getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(network)
        load()
    }

    /** A página também vê esta ponte dentro dos vídeos do YouTube: só falar e calar, nada mais. */
    private inner class Bridge {
        @JavascriptInterface fun speak(text: String, id: String) { speaker.speak(text, id.filter(Char::isDigit)) }
        @JavascriptInterface fun stopSpeaking() = speaker.stop()
    }

    private fun load() {
        main.removeCallbacks(retry)
        failed = false
        web.loadUrl(Endpoint.startUrl(server, prefs.getString("token", null), clinic))
    }

    private fun showFailure() {
        if (failed) return
        failed = true
        failures++
        status.text = getString(R.string.offline, server.substringAfter("://"))
        status.visibility = View.VISIBLE
        main.removeCallbacks(retry)
        main.postDelayed(retry, Endpoint.retryDelayMs(failures))
    }

    private inner class Client : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest) =
            req.isForMainFrame && !Endpoint.allowed(server, req.url.toString())

        // A página troca sozinha de /tv/parear para o link da TV: é aí que o app guarda a conexão.
        override fun onPageStarted(view: WebView, url: String, icon: Bitmap?) {
            Endpoint.tokenIn(server, url)?.let { prefs.edit().putString("token", it).apply() }
            if (url.endsWith("/tv/parear")) prefs.edit().remove("token").apply()
        }

        override fun onPageFinished(view: WebView, url: String) {
            if (failed) return
            failures = 0
            status.visibility = View.GONE
            view.requestFocus()
        }

        override fun onReceivedError(view: WebView, req: WebResourceRequest, error: WebResourceError) {
            if (req.isForMainFrame) showFailure()
        }

        override fun onReceivedHttpError(view: WebView, req: WebResourceRequest, res: WebResourceResponse) {
            if (req.isForMainFrame && res.statusCode >= 500) showFailure()
        }

        // TV Box com pouca memória mata a página: abre de novo em vez de fechar o app.
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            recreate()
            return true
        }
    }

    @SuppressLint("GestureBackNavigation", "RestrictedApi")
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val opens = event.keyCode == KeyEvent.KEYCODE_BACK || event.keyCode == KeyEvent.KEYCODE_MENU || event.keyCode == KeyEvent.KEYCODE_SETTINGS
        if (!opens) return super.dispatchKeyEvent(event)
        if (event.action == KeyEvent.ACTION_UP) showMenu()
        return true
    }

    private fun showMenu() {
        if (menu?.isShowing == true) return
        val voice = getString(if (speaker.ready) R.string.voice_ok else R.string.voice_missing)
        val items = listOf<Pair<Int, () -> Unit>>(
            R.string.menu_continue to {},
            R.string.menu_reload to { load() },
            R.string.menu_test_voice to { speaker.speak(getString(R.string.voice_test), "0") },
            R.string.menu_server to { showServer() },
            R.string.menu_disconnect to { confirmDisconnect() },
            R.string.menu_exit to { finish() },
        )
        menu = AlertDialog.Builder(this)
            .setTitle("${getString(R.string.app_name)} ${BuildConfig.VERSION_NAME} · $voice")
            .setItems(items.map { getString(it.first) }.toTypedArray()) { _, i -> items[i].second() }
            .show()
    }

    private fun confirmDisconnect() {
        menu = AlertDialog.Builder(this)
            .setMessage(R.string.disconnect_confirm)
            .setPositiveButton(R.string.menu_disconnect) { _, _ -> forget(); load() }
            .setNegativeButton(R.string.cancel, null)
            .show()
    }

    private fun forget() { prefs.edit().remove("token").apply() }

    private fun showServer() {
        val pad = (24 * resources.displayMetrics.density).toInt()
        fun field(hint: Int, value: String, type: Int) = EditText(this).apply { setHint(hint); setText(value); inputType = type; setSingleLine(); setSelectAllOnFocus(true) }
        val address = field(R.string.server_hint, server, InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI)
        val slug = field(R.string.clinic_hint, clinic, InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS)
        val form = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad / 2, pad, 0)
            for ((label, input) in listOf(R.string.server_label to address, R.string.clinic_label to slug)) {
                addView(TextView(context).apply { setText(label) })
                addView(input)
            }
        }
        menu = AlertDialog.Builder(this)
            .setTitle(R.string.menu_server)
            .setView(form)
            .setPositiveButton(R.string.save) { _, _ ->
                val next = Endpoint.parseServer(address.text.toString().ifBlank { Endpoint.DEFAULT_SERVER })
                if (next == null) {
                    Toast.makeText(this, R.string.server_invalid, Toast.LENGTH_LONG).show()
                } else {
                    // Outro servidor não conhece o link guardado.
                    if (next != server) forget()
                    prefs.edit().putString("server", next).putString("clinic", Endpoint.slug(slug.text.toString())).apply()
                    load()
                }
            }
            .setNegativeButton(R.string.cancel, null)
            .show()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        @Suppress("DEPRECATION") // a API nova só existe no Android 11+
        if (hasFocus) window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or
            View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
            View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
    }

    override fun onStart() { super.onStart(); web.onResume() }
    override fun onStop() { speaker.stop(); web.onPause(); super.onStop() }

    override fun onDestroy() {
        main.removeCallbacksAndMessages(null)
        getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(network)
        menu?.dismiss()
        speaker.release()
        web.destroy()
        super.onDestroy()
    }
}
