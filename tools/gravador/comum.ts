/** Peças comuns do gravador: caminhos, sessão salva e o navegador em 1920×1080. */
import { chromium, type Browser, type BrowserContext } from "playwright";
import { existsSync, mkdirSync, readFileSync } from "fs";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";

export const BASE_URL = process.env.GRAVADOR_URL ?? "https://www.conectasaudevc.com.br";
export const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
/** Tudo que é gerado (sessão, quadros, vídeos) fica em narracao/, que está fora do git. */
export const NARRACAO = join(RAIZ, "narracao");
export const VOZ = process.env.GRAVADOR_VOZ ?? "Thalita";
/** Logins da demo: recepção (ana@) para o Chat/Agenda, gestão (demo@) para Relatório/IA/Disparos. */
export type Perfil = "recepcao" | "gestao" | "medico" | "celular";
/** "celular" = o paciente no telefone: sem login, tela de celular. */
export const EMAIL_PERFIL: Record<Exclude<Perfil, "celular">, string> = { recepcao: "ana@clinicavida.demo", gestao: "demo@clinicavida.demo", medico: "livia@clinicavida.demo" };
/** Sessão salva de cada perfil (cookie da clínica demo). Nunca commitar. */
export const sessaoDe = (p: Perfil) => join(NARRACAO, ".auth", p === "recepcao" ? "demo.json" : `demo-${p}.json`);

/** Links da demo (TV, totem, QR, ficha) que o seed salva a cada execução. */
export function linksDemo(): { tv: string; totem: string; qr: string; ficha: string; fichaPaciente: string; geradoEm: string } {
  const p = join(NARRACAO, ".auth", "demo-links.json");
  if (!existsSync(p)) throw new Error("Sem narracao/.auth/demo-links.json: rode o seed da demo (ele salva os links).");
  return JSON.parse(readFileSync(p, "utf8"));
}
/** Tema do painel no vídeo: claro (verde-floresta, padrão desde 09/12); GRAVADOR_TEMA=dark para escuro. */
export const TEMA = process.env.GRAVADOR_TEMA ?? "light";

/** 1440×810 de tela, pintado a 4/3 → quadros 1920×1080 (16:9, texto nítido). */
export const VIEWPORT = { width: 1440, height: 810 };
export const ESCALA = 4 / 3;
export const SAIDA = { width: 1920, height: 1080 };

export function garantirPasta(p: string) {
  mkdirSync(p, { recursive: true });
  return p;
}

export async function abrirNavegador(opts: { visivel?: boolean } = {}): Promise<Browser> {
  return chromium.launch({ headless: !opts.visivel, args: ["--hide-scrollbars", "--lang=pt-BR"] });
}

export async function novoContexto(browser: Browser, perfil: Perfil | null = process.env.GRAVADOR_SEM_SESSAO === "1" ? null : "recepcao"): Promise<BrowserContext> {
  if (perfil === "celular") {
    return browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2.5,
      isMobile: true,
      hasTouch: true,
      locale: "pt-BR",
      timezoneId: "America/Sao_Paulo",
      colorScheme: "light",
    });
  }
  const sessao = perfil ? sessaoDe(perfil) : null;
  if (sessao && !existsSync(sessao)) {
    throw new Error(`Sem sessão de ${perfil} em ${sessao}. Rode antes: npm run login${perfil === "recepcao" ? "" : ` -- ${perfil}`}`);
  }
  return browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: ESCALA,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    colorScheme: "light",
    storageState: sessao ?? undefined,
  }).then(async (ctx) => {
    await ctx.addInitScript((tema) => { try { localStorage.setItem("theme", tema); localStorage.setItem("panel-theme-default", "light"); } catch {} }, TEMA);
    return ctx;
  });
}
