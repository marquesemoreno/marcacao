package br.com.conectasaudevc.tv

import org.junit.Assert.*
import org.junit.Test

class EndpointTest {
    private val site = Endpoint.DEFAULT_SERVER
    private val token = "Ab3_" + "x".repeat(39)

    @Test fun servidor() {
        assertEquals("https://www.conectasaudevc.com.br", Endpoint.parseServer(" www.conectasaudevc.com.br/ "))
        assertEquals("http://192.168.0.10:3000", Endpoint.parseServer("192.168.0.10:3000"))
        assertEquals("http://servidor.local", Endpoint.parseServer("servidor.local"))
        assertEquals("https://10.0.0.5", Endpoint.parseServer("https://10.0.0.5"))
    }

    @Test fun recusaHttpForaDaRedeLocalELixo() {
        for (bad in listOf("", "http://conectasaudevc.com.br", "http://8.8.8.8", "http://172.32.0.1", "http://192.168.0.1.mal.com", "ftp://10.0.0.1", "javascript:alert(1)", "https://a@b.com", "https://x.com/outra", "a b"))
            assertNull(bad, Endpoint.parseServer(bad))
    }

    @Test fun guardaSoLinkDeTvDoProprioServidor() {
        assertEquals(token, Endpoint.tokenIn(site, "https://conectasaudevc.com.br/tv/$token"))
        assertNull(Endpoint.tokenIn(site, "$site/tv/parear"))
        assertNull(Endpoint.tokenIn(site, "$site/tv/clinica-de-olhos-sao-jose-do-vale-1"))
        assertNull(Endpoint.tokenIn(site, "https://mal.com/tv/$token"))
    }

    @Test fun navegaSoNasTelasDeTv() {
        assertTrue(Endpoint.allowed(site, "$site/tv/parear"))
        assertFalse(Endpoint.allowed(site, "$site/entrar"))
        assertFalse(Endpoint.allowed(site, "http://www.conectasaudevc.com.br/tv/parear"))
    }

    @Test fun paginaInicialSlugEEspera() {
        assertEquals("$site/tv/parear", Endpoint.startUrl(site, null, ""))
        assertEquals("$site/tv/urolaser", Endpoint.startUrl(site, null, "urolaser"))
        assertEquals("$site/tv/$token", Endpoint.startUrl(site, token, "urolaser"))
        assertEquals("clinica-sao-jose", Endpoint.slug(" Clínica São José "))
        assertEquals(listOf(5_000L, 10_000L, 20_000L, 40_000L, 60_000L, 60_000L), (1..6).map(Endpoint::retryDelayMs))
    }
}
