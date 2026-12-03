/** Grava um vídeo de apresentação cena por cena na clínica demo, com cursor visível e a fala
 * da narração (narracao/<voz>/video-N/<cena>.mp3) por cima. Cada cena dura o tempo da fala
 * (ou das ações, se forem mais longas).
 *
 * Uso (em tools/gravador):
 *   npm run gravar -- 2            → todas as cenas do vídeo 2 + o vídeo montado
 *   npm run gravar -- 2 v2-c3 v2-c5 → só essas cenas (as outras ficam como estavam) + remonta
 *   npm run gravar -- 2 --ver       → mostra o navegador enquanto grava (para acompanhar)
 *
 * Saída: narracao/videos/video-N/<cena>.mp4 e narracao/videos/video-N.mp4 (1920×1080, 30 fps). */
import type { CDPSession, Locator, Page } from "playwright";
import { execFileSync } from "child_process";
import { existsSync, rmSync, writeFileSync } from "fs";
import { join } from "path";
import type { BrowserContext } from "playwright";
import { BASE_URL, NARRACAO, SAIDA, VIEWPORT, VOZ, abrirNavegador, garantirPasta, novoContexto, type Perfil } from "./comum";

export type Alvo = Locator | string;

/** O que cada cena recebe: navegação e um cursor que anda devagar (como uma pessoa). */
export interface Diretor {
  page: Page;
  ir(rota: string): Promise<void>;
  alvo(a: Alvo): Locator;
  texto(t: string | RegExp): Locator;
  mover(a: Alvo, opts?: { pausa?: number }): Promise<void>;
  clicar(a: Alvo, opts?: { pausa?: number }): Promise<void>;
  digitar(a: Alvo, texto: string): Promise<void>;
  rolar(a: Alvo): Promise<void>;
  rolarPagina(px: number): Promise<void>;
  pausa(ms: number): Promise<void>;
  /** Espera algo lento (servidor) fora do vídeo: o trecho parado é cortado e a cena continua dali. */
  esperar(fn: () => Promise<unknown>): Promise<void>;
}

export interface Cena {
  id: string;
  /** Quem está logado na cena (padrão: recepção). Relatório, IA e Disparos pedem gestão. */
  perfil?: Perfil;
  /** Antes de gravar (não aparece no vídeo): abrir a página certa, esperar carregar. */
  preparar?: (d: Diretor) => Promise<void>;
  /** Gravado. A fala começa 0,4 s depois do início. */
  acoes: (d: Diretor) => Promise<void>;
}

const ATRASO_FALA = 0.4;
const FOLGA_FINAL = 0.8;

// ---------- cursor falso (desenhado na página; o Chromium sem janela não mostra o do sistema) ----------
const CURSOR_SCRIPT = `
(() => {
  const KEY = "__gravadorCursor";
  const montar = () => {
    if (document.getElementById(KEY)) return;
    const el = document.createElement("div");
    el.id = KEY;
    el.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2l15 11.5-6.6.9 3.9 7.4-3 1.6-3.9-7.5L4 20.5z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg><span></span>';
    Object.assign(el.style, { position: "fixed", left: "0", top: "0", zIndex: "2147483647", pointerEvents: "none", willChange: "transform" });
    const ring = el.querySelector("span");
    Object.assign(ring.style, { position: "absolute", left: "-14px", top: "-14px", width: "28px", height: "28px", borderRadius: "50%", background: "rgba(4,134,94,.35)", transform: "scale(0)", transition: "transform .25s, opacity .35s", opacity: "0" });
    document.documentElement.appendChild(el);
    const pos = JSON.parse(sessionStorage.getItem(KEY) || '{"x":720,"y":420}');
    el.style.transform = "translate(" + pos.x + "px," + pos.y + "px)";
    window.addEventListener("mousemove", (e) => {
      el.style.transform = "translate(" + e.clientX + "px," + e.clientY + "px)";
      sessionStorage.setItem(KEY, JSON.stringify({ x: e.clientX, y: e.clientY }));
    }, true);
    window.addEventListener("mousedown", () => { ring.style.opacity = "1"; ring.style.transform = "scale(1)"; }, true);
    window.addEventListener("mouseup", () => { ring.style.opacity = "0"; ring.style.transform = "scale(1.6)"; setTimeout(() => { ring.style.transform = "scale(0)"; }, 350); }, true);
  };
  // Anda até (x, y) a cada quadro da tela; o gravador espera a promessa e depois move o mouse de verdade.
  window.__gravadorAndar = (x0, y0, x1, y1, ms) => new Promise((fim) => {
    const el = document.getElementById(KEY);
    if (!el) return fim();
    const t0 = performance.now();
    function passo(agora) {
      const t = Math.min(1, (agora - t0) / ms);
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      el.style.transform = "translate(" + (x0 + (x1 - x0) * e) + "px," + (y0 + (y1 - y0) * e) + "px)";
      if (t < 1) requestAnimationFrame(passo); else fim();
    }
    requestAnimationFrame(passo);
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", montar); else montar();
  new MutationObserver(() => montar()).observe(document, { childList: true, subtree: true });
})();
`;


/** Trechos cortados da cena atual (segundos, relógio do sistema). */
const cortes: [number, number][] = [];
/** Tempo da cena sem os trechos cortados. */
const tempoUtil = (t: number, inicio: number) =>
  t - inicio - cortes.reduce((s, [a, b]) => s + Math.max(0, Math.min(b, t) - Math.max(a, inicio)), 0);

function criarDiretor(page: Page): Diretor {
  let pos = { x: VIEWPORT.width / 2, y: VIEWPORT.height / 2 };
  const alvo = (a: Alvo) => (typeof a === "string" ? page.locator(a).first() : a);
  const pausa = (ms: number) => page.waitForTimeout(ms);
  const andarAte = async (x: number, y: number) => {
    const dist = Math.hypot(x - pos.x, y - pos.y);
    const dur = Math.min(900, 300 + dist * 0.5);
    // O cursor anda dentro da página, a cada quadro (requestAnimationFrame): um mouse.move por passo
    // dependia da ida e volta ao navegador e dava trancos quando a página estava ocupada.
    // No fim, um mouse.move real no destino (hover e clique continuam de verdade).
    await page.evaluate(`window.__gravadorAndar && window.__gravadorAndar(${pos.x}, ${pos.y}, ${x}, ${y}, ${dur})`).catch(() => {});
    await page.mouse.move(x, y);
    pos = { x, y };
  };
  const centro = async (a: Alvo) => {
    const l = alvo(a);
    await l.waitFor({ state: "visible", timeout: 30_000 });
    await l.scrollIntoViewIfNeeded();
    const b = await l.boundingBox();
    if (!b) throw new Error(`Sem posição para ${String(a)}`);
    return { x: b.x + Math.min(b.width / 2, 60), y: b.y + b.height / 2 };
  };
  const d: Diretor = {
    page,
    alvo,
    texto: (t) => page.getByText(t).filter({ visible: true }).first(),
    pausa,
    async esperar(fn) {
      const t0 = Date.now() / 1000;
      await fn();
      await pausa(300);
      cortes.push([t0, Date.now() / 1000]);
    },
    async ir(rota) {
      await page.goto(`${BASE_URL}${rota}`, { waitUntil: "domcontentloaded", timeout: 120_000 });
      await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {});
      await page.mouse.move(pos.x, pos.y);
    },
    async mover(a, opts) {
      const c = await centro(a);
      await andarAte(c.x, c.y);
      await pausa(opts?.pausa ?? 600);
    },
    async clicar(a, opts) {
      const c = await centro(a);
      await andarAte(c.x, c.y);
      await pausa(180);
      await page.mouse.down();
      await pausa(90);
      await page.mouse.up();
      await pausa(opts?.pausa ?? 600);
    },
    async digitar(a, texto) {
      await d.clicar(a, { pausa: 300 });
      await page.keyboard.type(texto, { delay: 55 });
      await pausa(500);
    },
    async rolar(a) {
      await alvo(a).evaluate((el) => el.scrollIntoView({ behavior: "smooth", block: "center" }));
      await pausa(900);
    },
    async rolarPagina(px) {
      await page.mouse.wheel(0, px);
      await pausa(900);
    },
  };
  return d;
}

// ---------- captura (CDP screencast em JPEG de alta qualidade → ffmpeg) ----------
interface Quadro { arquivo: string; t: number }

async function capturar(cdp: CDPSession, pasta: string) {
  const quadros: Quadro[] = [];
  let n = 0;
  cdp.on("Page.screencastFrame", (f) => {
    // Confirma antes de gravar o arquivo: o Chromium só pinta o próximo quadro depois do ack.
    cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
    const arquivo = join(pasta, `q${String(++n).padStart(6, "0")}.jpg`);
    writeFileSync(arquivo, Buffer.from(f.data, "base64"));
    // Hora em que o quadro foi pintado (não a hora em que chegou aqui): movimento sem tranco.
    quadros.push({ arquivo, t: f.metadata.timestamp ?? Date.now() / 1000 });
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 85, maxWidth: SAIDA.width, maxHeight: SAIDA.height, everyNthFrame: 1 });
  return {
    quadros,
    parar: () => cdp.send("Page.stopScreencast").catch(() => {}),
  };
}

function duracaoAudio(mp3: string): number {
  const out = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", mp3]).toString();
  return parseFloat(out);
}

function montarCena(quadros: Quadro[], inicio: number, total: number, audio: string | null, saida: string, pasta: string) {
  if (!quadros.length) throw new Error("Nenhum quadro capturado");
  const lista: string[] = ["ffconcat version 1.0"];
  for (let i = 0; i < quadros.length; i++) {
    const ini = Math.max(tempoUtil(quadros[i].t, inicio), 0);
    const fim = i + 1 < quadros.length ? Math.max(tempoUtil(quadros[i + 1].t, inicio), 0) : total;
    lista.push(`file '${quadros[i].arquivo.replace(/\\/g, "/")}'`, `duration ${Math.max(fim - ini, 0.001).toFixed(3)}`);
  }
  lista.push(`file '${quadros[quadros.length - 1].arquivo.replace(/\\/g, "/")}'`);
  const listaPath = join(pasta, "lista.txt");
  writeFileSync(listaPath, lista.join("\n"));
  const vf = `scale=${SAIDA.width}:${SAIDA.height}:force_original_aspect_ratio=decrease,pad=${SAIDA.width}:${SAIDA.height}:(ow-iw)/2:(oh-ih)/2:0x0b1220,fps=30,format=yuv420p`;
  const args = ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", listaPath];
  if (audio) args.push("-itsoffset", String(ATRASO_FALA), "-i", audio);
  else args.push("-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo");
  args.push("-vf", vf, "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-af", "apad", "-c:a", "aac", "-b:a", "160k", "-ar", "44100", "-ac", "2", "-t", total.toFixed(3), saida);
  execFileSync("ffmpeg", args, { stdio: "inherit" });
}

function juntar(pastaVideo: string, ordem: string[], saida: string) {
  const partes = ordem.map((id) => join(pastaVideo, `${id}.mp4`)).filter((p) => existsSync(p));
  const lista = join(pastaVideo, "juntar.txt");
  writeFileSync(lista, partes.map((p) => `file '${p.replace(/\\/g, "/")}'`).join("\n"));
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", lista, "-c", "copy", saida], { stdio: "inherit" });
  return partes.length;
}

// ---------- principal ----------
const args = process.argv.slice(2);
const ver = args.includes("--ver");
const [video, ...filtro] = args.filter((a) => !a.startsWith("--"));
if (!video) {
  console.error("Uso: npm run gravar -- <número do vídeo> [cenas…] [--ver]");
  process.exit(1);
}
const { cenas } = (await import(`./cenas/video-${video}.ts`)) as { cenas: Cena[] };
const escolhidas = filtro.length ? cenas.filter((c) => filtro.includes(c.id)) : cenas;
const pastaVideo = garantirPasta(join(NARRACAO, "videos", `video-${video}`));
const pastaFalas = join(NARRACAO, VOZ, `video-${video}`);

const browser = await abrirNavegador({ visivel: ver });
const palcos = new Map<Perfil, { context: BrowserContext; page: Page; d: Diretor }>();
async function palco(perfil: Perfil) {
  let p = palcos.get(perfil);
  if (!p) {
    const context = await novoContexto(browser, perfil);
    await context.addInitScript(CURSOR_SCRIPT);
    const page = await context.newPage();
    p = { context, page, d: criarDiretor(page) };
    palcos.set(perfil, p);
  }
  return p;
}

for (const cena of escolhidas) {
  const { context, page, d } = await palco(cena.perfil ?? "recepcao");
  const mp3 = join(pastaFalas, `${cena.id}.mp3`);
  const audio = existsSync(mp3) ? mp3 : null;
  const fala = audio ? duracaoAudio(audio) : 0;
  if (!audio) console.warn(`⚠️  ${cena.id}: sem fala em ${mp3} (cena muda)`);
  const pastaQuadros = join(pastaVideo, `_quadros-${cena.id}`);
  rmSync(pastaQuadros, { recursive: true, force: true });
  garantirPasta(pastaQuadros);

  process.stdout.write(`🎬 ${cena.id} (fala ${fala.toFixed(1)} s)… `);
  try {
    if (cena.preparar) await cena.preparar(d);
  } catch (e) {
    console.error(`\n❌ ${cena.id}: falhou ao preparar (painel lento?): ${(e as Error).message.split("\n")[0]}`);
    continue;
  }
  await page.waitForTimeout(400);
  const cdp = await context.newCDPSession(page);
  const cap = await capturar(cdp, pastaQuadros);
  cortes.length = 0;
  const inicio = Date.now() / 1000;
  await page.mouse.move(VIEWPORT.width / 2 + 1, VIEWPORT.height / 2 + 1).catch(() => {});
  try {
    await cena.acoes(d);
  } catch (e) {
    await cap.parar();
    await page.screenshot({ path: join(pastaVideo, `ERRO-${cena.id}.png`) });
    console.error(`\n❌ ${cena.id} falhou (print em ERRO-${cena.id}.png):`, (e as Error).message);
    continue;
  }
  const alvoFim = fala ? ATRASO_FALA + fala + FOLGA_FINAL : 0;
  const faltam = alvoFim - tempoUtil(Date.now() / 1000, inicio);
  if (faltam > 0) await page.waitForTimeout(faltam * 1000);
  await cap.parar();
  await cdp.detach().catch(() => {});
  const total = tempoUtil(Date.now() / 1000, inicio);
  montarCena(cap.quadros, inicio, total, audio, join(pastaVideo, `${cena.id}.mp4`), pastaQuadros);
  rmSync(pastaQuadros, { recursive: true, force: true });
  console.log(`ok (${total.toFixed(1)} s${fala && total > alvoFim + 0.5 ? " — ações mais longas que a fala" : ""})`);
}
await browser.close();

const n = juntar(pastaVideo, cenas.map((c) => c.id), join(NARRACAO, "videos", `video-${video}.mp4`));
const faltando = cenas.filter((c) => !existsSync(join(pastaVideo, `${c.id}.mp4`))).map((c) => c.id);
console.log(`\n📼 narracao/videos/video-${video}.mp4 (${n}/${cenas.length} cenas)${faltando.length ? ` — faltam: ${faltando.join(", ")}` : ""}`);
