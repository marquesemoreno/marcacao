import { z } from "zod";

/**
 * Site de prévia para prospecção (Admin › Sites, dez/2026). Ideia do gerador de sites do
 * prospecta-maps (MazyOS); o modelo abaixo é próprio, porque este repositório é público.
 *
 * O HTML é montado na hora em /previa/<slug> a partir dos dados salvos (tabela preview_sites):
 * página única, sem JavaScript, `noindex`, com selo de prévia — usa nome e fotos de outra
 * empresa, então nunca deve aparecer no Google. Todo texto passa por `esc`.
 */

const text = (max: number) => z.string().trim().max(max);
const item = z.object({ titulo: text(80).min(1), desc: text(240).default("") });
const httpsUrl = z.string().trim().url().refine((u) => u.startsWith("https://"), "Use um link https");

export const previewSiteSchema = z.object({
  nome: text(100).min(2),
  oQueFaz: text(120).min(2),
  cidade: text(80).min(2),
  bairro: text(80).default(""),
  /** Só dígitos; ganha o 55 se vier sem. */
  whatsapp: z
    .string()
    .transform((v) => v.replace(/\D/g, ""))
    .transform((d) => (d.length === 10 || d.length === 11 ? `55${d}` : d))
    .refine((d) => d.length >= 12 && d.length <= 13, "WhatsApp inválido"),
  cor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Cor no formato #RRGGBB"),
  titulo: text(120).min(2),
  subtitulo: text(300).default(""),
  servicos: z.array(item).max(9).default([]),
  passos: z.array(item).max(4).default([]),
  avaliacoes: z.array(z.object({ texto: text(500).min(1), autor: text(60).default("") })).max(6).default([]),
  fotoHero: z.union([httpsUrl, z.literal("")]).default(""),
  fotos: z.array(httpsUrl).max(9).default([]),
  nota: text(5).default(""),
  nAvaliacoes: text(8).default(""),
  endereco: text(200).default(""),
  horario: text(120).default(""),
  cta: text(60).default("Chamar no WhatsApp"),
  msgWhats: text(200).default("Olá! Vim pelo site e quero mais informações."),
});

export type PreviewSiteData = z.output<typeof previewSiteSchema>;
export type PreviewSiteInput = z.input<typeof previewSiteSchema>;

export const siteSlug = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Cor escura da marca (botão em hover, rodapé) e cor do texto sobre a marca. */
function shades(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const dark = `#${[r, g, b].map((c) => Math.round(c * 0.72).toString(16).padStart(2, "0")).join("")}`;
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return { dark, onBrand: lum > 0.6 ? "#111111" : "#ffffff" };
}

export function renderPreviewSite(d: PreviewSiteData, signature: string): string {
  const { dark, onBrand } = shades(d.cor);
  const wa = `https://wa.me/${d.whatsapp}?text=${encodeURIComponent(d.msgWhats)}`;
  const btn = (label: string) => `<a class="btn" href="${esc(wa)}" target="_blank" rel="noopener">${esc(label)}</a>`;
  const where = [d.bairro, d.cidade].filter(Boolean).join(" · ");
  const section = (id: string, title: string, body: string) =>
    `<section id="${id}"><div class="wrap"><h2>${esc(title)}</h2>${body}</div></section>`;

  const parts: string[] = [];
  if (d.nota && d.nAvaliacoes)
    parts.push(`<div class="stats wrap"><div><b>${esc(d.nota)}</b><span>nota no Google</span></div><div><b>${esc(d.nAvaliacoes)}</b><span>avaliações</span></div><div><b>${esc(d.cidade)}</b><span>atendimento local</span></div></div>`);
  if (d.servicos.length)
    parts.push(section("servicos", "O que fazemos", `<div class="grid">${d.servicos.map((s) => `<div class="card"><h3>${esc(s.titulo)}</h3><p>${esc(s.desc)}</p></div>`).join("")}</div>`));
  if (d.fotos.length)
    parts.push(section("fotos", "Fotos", `<div class="gallery">${d.fotos.map((f) => `<img src="${esc(f)}" alt="Foto de ${esc(d.nome)}" loading="lazy">`).join("")}</div>`));
  if (d.passos.length)
    parts.push(section("como", "Como funciona", `<ol class="steps">${d.passos.map((p) => `<li><h3>${esc(p.titulo)}</h3><p>${esc(p.desc)}</p></li>`).join("")}</ol>`));
  if (d.avaliacoes.length)
    parts.push(section("avaliacoes", "Quem já é cliente", `<div class="grid">${d.avaliacoes.map((a) => `<figure class="card"><blockquote>“${esc(a.texto)}”</blockquote>${a.autor ? `<figcaption>${esc(a.autor)}</figcaption>` : ""}</figure>`).join("")}</div>`));
  parts.push(
    section(
      "contato",
      `Fale com ${d.nome}`,
      `<p class="lead">${[d.endereco, d.horario].filter(Boolean).map(esc).join("<br>") || "Atendimento pelo WhatsApp."}</p>${btn(d.cta)}${
        d.endereco ? `<p><a class="map" href="https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(`${d.endereco} ${d.cidade}`)}" target="_blank" rel="noopener">Ver no mapa</a></p>` : ""
      }`,
    ),
  );

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(d.nome)} · ${esc(d.oQueFaz)} em ${esc(d.cidade)}</title>
<meta name="description" content="${esc(d.subtitulo || `${d.oQueFaz} em ${d.cidade}`)}">
<style>
:root{--brand:${d.cor};--dark:${dark};--on:${onBrand}}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1d1d1f;background:#fff;line-height:1.55}
.wrap{max-width:1040px;margin:0 auto;padding:0 20px}
.badge{background:#1d1d1f;color:#fff;text-align:center;font-size:13px;padding:8px 12px}
header.hero{background:linear-gradient(180deg,color-mix(in srgb,var(--brand) 12%,#fff),#fff);padding:56px 0 40px}
.hero .wrap{display:grid;gap:32px;align-items:center}
@media(min-width:820px){.hero .wrap{grid-template-columns:1.1fr .9fr}}
.eyebrow{color:var(--dark);font-weight:600;font-size:14px;margin:0 0 8px}
h1{font-size:clamp(32px,5vw,52px);line-height:1.08;letter-spacing:-.02em;margin:0 0 16px}
.lead{font-size:18px;color:#4a4a50;margin:0 0 24px}
.btn{display:inline-block;background:var(--brand);color:var(--on);font-weight:600;padding:14px 24px;border-radius:999px;text-decoration:none}
.btn:hover{background:var(--dark);color:#fff}
.hero img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:24px}
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:8px;text-align:center}
.stats div{background:#f5f5f7;border-radius:16px;padding:16px}.stats b{display:block;font-size:22px}.stats span{font-size:13px;color:#6e6e73}
section{padding:56px 0}section:nth-of-type(even){background:#f5f5f7}
h2{font-size:30px;letter-spacing:-.01em;margin:0 0 24px}h3{margin:0 0 6px;font-size:18px}
.grid{display:grid;gap:16px}@media(min-width:720px){.grid{grid-template-columns:repeat(3,1fr)}}
.card{background:#fff;border-radius:18px;padding:20px;margin:0;box-shadow:0 1px 2px rgba(0,0,0,.06)}.card p{margin:0;color:#4a4a50}
blockquote{margin:0 0 10px;font-size:16px}figcaption{color:#6e6e73;font-size:14px}
.gallery{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(220px,1fr))}.gallery img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:16px}
.steps{display:grid;gap:16px;padding:0;list-style:none;counter-reset:s}@media(min-width:720px){.steps{grid-template-columns:repeat(${Math.max(d.passos.length, 1)},1fr)}}
.steps li{counter-increment:s}.steps li::before{content:counter(s);display:inline-grid;place-items:center;width:36px;height:36px;border-radius:50%;background:var(--brand);color:var(--on);font-weight:700;margin-bottom:10px}
.map{color:var(--dark)}
footer{padding:28px 0;font-size:13px;color:#6e6e73;text-align:center}
.float{position:fixed;right:16px;bottom:16px;box-shadow:0 6px 20px rgba(0,0,0,.18)}
</style>
</head>
<body>
<div class="badge">Prévia de site feita por ${esc(signature)} para ${esc(d.nome)}. Ainda não publicada.</div>
<header class="hero"><div class="wrap">
<div>
<p class="eyebrow">${esc(d.oQueFaz)}${where ? ` · ${esc(where)}` : ""}</p>
<h1>${esc(d.titulo)}</h1>
${d.subtitulo ? `<p class="lead">${esc(d.subtitulo)}</p>` : ""}
${btn(d.cta)}
</div>
${d.fotoHero ? `<img src="${esc(d.fotoHero)}" alt="${esc(d.nome)}">` : ""}
</div></header>
${parts.join("\n")}
<footer>${esc(d.nome)} · ${esc(d.cidade)}<br>Prévia criada por ${esc(signature)}</footer>
<a class="btn float" href="${esc(wa)}" target="_blank" rel="noopener" aria-label="WhatsApp">WhatsApp</a>
</body>
</html>`;
}
