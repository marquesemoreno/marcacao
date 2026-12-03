/** Vídeo 0 — Vitrine (docs/gravacao-video-0.md): monta trechos das cenas já gravadas, sem a voz delas,
 * com a narração própria (narracao/<voz>/video-0) e uma tela final gerada aqui.
 * Uso (em tools/gravador): npx tsx vitrine.ts   → narracao/videos/video-0.mp4 */
import { execFileSync } from "child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "fs";
import { join } from "path";
import { NARRACAO, RAIZ, SAIDA, VOZ, abrirNavegador, garantirPasta } from "./comum";

/** Cada cena: a fala e os trechos (vídeo, segundo de início, peso no tempo da cena). */
const ROTEIRO: { fala: string; trechos: [string, number, number][] }[] = [
  { fala: "v0-c1", trechos: [["video-1/v1-c1", 0, 1]] },
  { fala: "v0-c2", trechos: [["video-1/v1-c3", 1.5, 1]] },
  { fala: "v0-c3", trechos: [["video-2/v2-c3", 0, 1]] },
  { fala: "v0-c4", trechos: [["video-3/v3-c1", 0.3, 1], ["video-3/v3-c4", 1.2, 1], ["video-3/v3-c6b", 6, 1.2]] },
  { fala: "v0-c5", trechos: [["video-5/v5-c6", 2, 1.4], ["video-5/v5-c7", 0, 1]] },
  { fala: "v0-c6", trechos: [["video-6/v6-c2", 0.5, 1], ["video-6/v6-c7", 0.5, 1]] },
  { fala: "v0-c7", trechos: [["final", 0, 1]] },
];
const ANTES = 0.4;
const DEPOIS = 0.7;
const WHATSAPP = "(77) 99970-8403";
const SITE = "conectasaudevc.com.br";

const videos = join(NARRACAO, "videos");
const pasta = garantirPasta(join(videos, "video-0"));
const duracao = (f: string) => parseFloat(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString());
const ff = (args: string[]) => execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args], { stdio: "inherit" });
const formato = `scale=${SAIDA.width}:${SAIDA.height}:force_original_aspect_ratio=decrease,pad=${SAIDA.width}:${SAIDA.height}:(ow-iw)/2:(oh-ih)/2:0x0b1220,fps=30,format=yuv420p,setsar=1`;

// Tela final: logo + chamada, pintada pelo Chromium em 1920×1080.
const final = join(pasta, "final.png");
{
  const icone = readFileSync(join(RAIZ, "public", "logo-icon.svg"), "utf8");
  const browser = await abrirNavegador();
  const page = await browser.newPage({ viewport: { width: 1440, height: 810 }, deviceScaleFactor: 4 / 3 });
  await page.setContent(`<html><body style="margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:28px;background:radial-gradient(circle at 50% 40%,#123a37,#0b1220 70%);font-family:'Segoe UI',system-ui,sans-serif;color:#e2e8f0">
    <div style="display:flex;align-items:center;gap:28px"><div style="width:120px;height:120px">${icone.replace("<svg", '<svg width="120" height="120"')}</div>
      <div style="font-size:84px;font-weight:800;letter-spacing:-1.5px;color:#fff">Conecta <span style="color:#2dd4bf">Saúde</span></div></div>
    <div style="font-size:40px;font-weight:600;color:#fff">Sua recepção, sem paciente esquecido.</div>
    <div style="display:flex;gap:40px;font-size:30px;margin-top:12px">
      <span style="background:#04865e;color:#fff;padding:14px 28px;border-radius:999px;font-weight:600">WhatsApp ${WHATSAPP}</span>
      <span style="padding:14px 0">${SITE}</span>
    </div></body></html>`);
  await page.waitForTimeout(300);
  await page.screenshot({ path: final });
  await browser.close();
}

const partes: string[] = [];
const falas: { arquivo: string; inicio: number }[] = [];
let t = 0;
for (const [i, cena] of ROTEIRO.entries()) {
  const mp3 = join(NARRACAO, VOZ, "video-0", `${cena.fala}.mp3`);
  if (!existsSync(mp3)) throw new Error(`Sem fala ${mp3}: rode python narracao/gerar.py ${VOZ} 0`);
  const total = ANTES + duracao(mp3) + DEPOIS;
  falas.push({ arquivo: mp3, inicio: t + ANTES });
  const pesos = cena.trechos.reduce((s, x) => s + x[2], 0);
  for (const [j, [origem, de, peso]] of cena.trechos.entries()) {
    const dur = (total * peso) / pesos;
    const saida = join(pasta, `p${i}-${j}.mp4`);
    if (origem === "final") {
      ff(["-loop", "1", "-t", dur.toFixed(3), "-i", final, "-vf", formato, "-an", "-c:v", "libx264", "-crf", "18", saida]);
    } else {
      const arq = join(videos, `${origem}.mp4`);
      if (!existsSync(arq)) throw new Error(`Falta ${arq}: grave esse vídeo antes.`);
      // tpad: se o trecho acabar antes, segura o último quadro.
      ff(["-ss", String(de), "-i", arq, "-t", dur.toFixed(3), "-vf", `${formato},tpad=stop_mode=clone:stop_duration=${dur.toFixed(3)}`, "-an", "-c:v", "libx264", "-crf", "18", "-t", dur.toFixed(3), saida]);
    }
    partes.push(saida);
  }
  t += total;
}

const lista = join(pasta, "partes.txt");
writeFileSync(lista, partes.map((p) => `file '${p.replace(/\\/g, "/")}'`).join("\n"));
const mudo = join(pasta, "mudo.mp4");
ff(["-f", "concat", "-safe", "0", "-i", lista, "-c", "copy", mudo]);

const entradas = falas.flatMap((f) => ["-i", f.arquivo]);
const atrasos = falas.map((f, k) => `[${k + 1}:a]adelay=${Math.round(f.inicio * 1000)}|${Math.round(f.inicio * 1000)}[a${k}]`).join(";");
const mix = `${atrasos};${falas.map((_, k) => `[a${k}]`).join("")}amix=inputs=${falas.length}:normalize=0[voz]`;
const saida = join(videos, "video-0.mp4");
ff(["-i", mudo, ...entradas, "-filter_complex", mix, "-map", "0:v", "-map", "[voz]", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-ar", "44100", "-ac", "2", "-t", t.toFixed(3), saida]);
for (const p of [...partes, mudo, lista]) rmSync(p, { force: true });
console.log(`📼 ${saida} (${t.toFixed(1)} s)`);
