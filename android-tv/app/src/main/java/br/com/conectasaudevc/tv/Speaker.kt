package br.com.conectasaudevc.tv

import android.content.Context
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.Locale

/** Voz do Android em pt-BR: a WebView não tem speechSynthesis. Sem voz instalada, avisa "terminei"
 * na hora e a TV segue só com o gongo e o nome na tela. */
class Speaker(context: Context, private val onDone: (String) -> Unit) {
    @Volatile var ready = false
        private set

    private val tts: TextToSpeech = TextToSpeech(context.applicationContext) { status -> setup(status) }

    private fun setup(status: Int) {
        if (status != TextToSpeech.SUCCESS) return
        if (tts.setLanguage(Locale("pt", "BR")) < TextToSpeech.LANG_AVAILABLE) return
        tts.setSpeechRate(0.92f)
        tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(id: String) {}
            override fun onDone(id: String) = onDone.invoke(id)
            @Deprecated("Deprecated in Java") override fun onError(id: String) = onDone.invoke(id)
            override fun onStop(id: String, interrupted: Boolean) = onDone.invoke(id)
        })
        ready = true
    }

    fun speak(text: String, id: String) {
        if (!ready || tts.speak(text.take(400), TextToSpeech.QUEUE_ADD, null, id) != TextToSpeech.SUCCESS) onDone(id)
    }

    fun stop() { tts.stop() }
    fun release() { tts.shutdown() }
}
