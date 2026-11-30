/** Peças comuns do gravador: caminhos, sessão salva e o navegador em 1920×1080. */
import { chromium, type Browser, type BrowserContext } from "playwright";
import { existsSync, mkdirSync } from "fs";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";

export const BASE_URL = process.env.GRAVADOR_URL ?? "https://www.conectasaudevc.com.br";
export const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
/** Tudo que é gerado (sessão, quadros, vídeos) fica em narracao/, que está fora do git. */
export const NARRACAO = join(RAIZ, "narracao");
export const VOZ = process.env.GRAVADOR_VOZ ?? "Thalita";
/** Sessão de quem fez o login (cookie da clínica demo). Nunca commitar. */
export const SESSAO = join(NARRACAO, ".auth", "demo.json");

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

export async function novoContexto(browser: Browser, comSessao = process.env.GRAVADOR_SEM_SESSAO !== "1"): Promise<BrowserContext> {
  if (comSessao && !existsSync(SESSAO)) {
    throw new Error(`Sem sessão salva em ${SESSAO}. Rode antes: npm run login`);
  }
  return browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: ESCALA,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    colorScheme: "light",
    storageState: comSessao ? SESSAO : undefined,
  });
}
