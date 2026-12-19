package br.com.conectasaudevc.tv

import java.net.URI

/** Endereços que o app pode abrir. Sem Android aqui, para testar no computador. */
object Endpoint {
    const val DEFAULT_SERVER = "https://www.conectasaudevc.com.br"

    /** "192.168.0.10:3000" → "http://192.168.0.10:3000"; null se não servir.
     * http só na rede local: pela internet os nomes dos pacientes iriam abertos. */
    fun parseServer(raw: String): String? {
        val text = raw.trim().trimEnd('/')
        if (text.isEmpty() || text.any { it.isWhitespace() }) return null
        val uri = try {
            URI(if ("://" in text) text else (if (isLan(text.substringBefore(':'))) "http://" else "https://") + text)
        } catch (e: Exception) {
            return null
        }
        val scheme = uri.scheme?.lowercase()
        val host = uri.host?.lowercase() ?: return null
        if (uri.userInfo != null || !uri.path.isNullOrEmpty() || uri.query != null || uri.fragment != null) return null
        if (scheme != "https" && !(scheme == "http" && isLan(host))) return null
        return "$scheme://$host" + if (uri.port == -1) "" else ":${uri.port}"
    }

    fun isLan(host: String): Boolean {
        if (host.equals("localhost", true) || host.endsWith(".local", true)) return true
        val p = host.split(".").map { it.toIntOrNull() ?: return false }
        if (p.size != 4 || p.any { it !in 0..255 }) return false
        return p[0] == 10 || p[0] == 127 || (p[0] == 192 && p[1] == 168) || (p[0] == 172 && p[1] in 16..31)
    }

    /** Página inicial: a TV já conectada, a tela de código da clínica ou a de qualquer clínica. */
    fun startUrl(server: String, token: String?, clinic: String): String = "$server/tv/${token ?: clinic.ifEmpty { "parear" }}"

    /** Link da TV (o segredo tem 32 ou 43 letras; endereço de clínica é minúsculo e com hífen). */
    fun tokenIn(server: String, url: String): String? {
        if (!allowed(server, url)) return null
        val last = URI(url).path.removePrefix("/tv/")
        return last.takeIf { Regex("[A-Za-z0-9_-]{32}|[A-Za-z0-9_-]{43}").matches(it) && it.any(Char::isUpperCase) }
    }

    /** O app só navega pelas telas de TV do servidor escolhido (com ou sem www). */
    fun allowed(server: String, url: String): Boolean {
        val a = URI(server)
        val b = try { URI(url) } catch (e: Exception) { return false }
        return b.scheme == a.scheme && b.port == a.port && bare(b.host) == bare(a.host) && b.path.orEmpty().startsWith("/tv/")
    }

    private fun bare(host: String?) = host?.lowercase()?.removePrefix("www.")

    /** "Clínica São José" ou "clinica-sao-jose" → "clinica-sao-jose" (igual a clinicSlug no servidor). */
    fun slug(raw: String): String = java.text.Normalizer.normalize(raw, java.text.Normalizer.Form.NFD)
        .replace(Regex("[\\u0300-\\u036f]"), "").lowercase().replace(Regex("[^a-z0-9]+"), "-").trim('-')

    /** Espera antes de tentar de novo: 5, 10, 20, 40 e depois 60 s. */
    fun retryDelayMs(failures: Int): Long = minOf(60_000L, 5_000L shl (failures - 1).coerceIn(0, 4))
}
