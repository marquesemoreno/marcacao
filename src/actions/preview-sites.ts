"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdminSession } from "@/lib/session";
import { aiChat, isAiConfigured } from "@/lib/ai-gateway";
import { errorSummary } from "@/lib/safe-error";
import { previewSiteSchema, siteSlug, type PreviewSiteInput } from "@/lib/preview-site";

/** Admin › Sites: sites de prévia da prospecção, servidos em /previa/<slug>. */
export async function listPreviewSites() {
  await requireAdminSession();
  return prisma.previewSite.findMany({ orderBy: { updatedAt: "desc" }, select: { id: true, slug: true, nome: true, dados: true, updatedAt: true } });
}

export async function savePreviewSite(id: string | null, input: PreviewSiteInput): Promise<{ ok: true; slug: string } | { ok: false; error: string }> {
  await requireAdminSession();
  const parsed = previewSiteSchema.safeParse(input);
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    return { ok: false, error: `${i.path.join(".") || "dados"}: ${i.message}` };
  }
  const dados = parsed.data;
  if (id) {
    const site = await prisma.previewSite.update({ where: { id }, data: { nome: dados.nome, dados } });
    revalidatePath("/admin/sites");
    return { ok: true, slug: site.slug };
  }
  const base = siteSlug(dados.nome) || "site";
  let slug = base;
  for (let n = 2; await prisma.previewSite.findUnique({ where: { slug }, select: { id: true } }); n++) slug = `${base}-${n}`;
  await prisma.previewSite.create({ data: { slug, nome: dados.nome, dados } });
  revalidatePath("/admin/sites");
  return { ok: true, slug };
}

export async function deletePreviewSite(id: string) {
  await requireAdminSession();
  await prisma.previewSite.delete({ where: { id } });
  revalidatePath("/admin/sites");
}

export type SiteCopy = {
  titulo: string;
  subtitulo: string;
  servicos: { titulo: string; desc: string }[];
  passos: { titulo: string; desc: string }[];
  cta: string;
};

/** Escreve os textos do site a partir do que a ficha mostra. Regra do prospecta-maps: nada
 * inventado — serviço só do ramo, das avaliações ou do que o admin escreveu. */
export async function writePreviewSiteCopy(input: {
  nome: string;
  oQueFaz: string;
  cidade: string;
  bairro?: string;
  avaliacoes?: string[];
  notas?: string;
}): Promise<{ ok: true; copy: SiteCopy } | { ok: false; error: string }> {
  await requireAdminSession();
  if (!isAiConfigured()) return { ok: false, error: "A IA não está configurada." };
  const prompt = [
    `Empresa: ${input.nome}`,
    `Ramo: ${input.oQueFaz}`,
    `Cidade: ${input.cidade}${input.bairro ? ` (bairro ${input.bairro})` : ""}`,
    input.notas ? `Informações do dono/ficha: ${input.notas}` : "",
    input.avaliacoes?.length ? `Trechos reais de avaliações:\n- ${input.avaliacoes.slice(0, 8).join("\n- ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  try {
    const r = await aiChat(
      { feature: "prospeccao", preserveTerms: [input.nome, input.cidade] },
      {
        model: process.env.OPENAI_MODEL || "gpt-4o-mini",
        temperature: 0.6,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: [
              "Você escreve o texto de um site de uma página para um negócio local brasileiro.",
              'Responda SOMENTE JSON: {"titulo":"...","subtitulo":"...","servicos":[{"titulo":"...","desc":"..."}],"passos":[{"titulo":"...","desc":"..."}],"cta":"..."}',
              "- titulo: até 60 caracteres, o benefício para o cliente, sem o nome da empresa.",
              "- subtitulo: 1 frase com o que faz e onde.",
              "- servicos: 3 a 6, só o que é típico do ramo ou aparece nas avaliações. Nada inventado (preço, prazo, ano de fundação, prêmio).",
              "- passos: 3 passos de como contratar pelo WhatsApp.",
              "- cta: até 30 caracteres, ex.: Pedir orçamento no WhatsApp.",
              "Português do Brasil, frases curtas, sem travessão, sem superlativo, sem promessa de resultado.",
              "Se for clínica ou consultório: sem diagnóstico, sem nome de remédio, sem antes e depois.",
            ].join("\n"),
          },
          { role: "user", content: prompt },
        ],
      },
    );
    const j = JSON.parse(r.choices[0]?.message?.content ?? "{}") as Partial<SiteCopy>;
    const items = (v: unknown) =>
      (Array.isArray(v) ? v : [])
        .map((x) => ({ titulo: String((x as SiteCopy["servicos"][0])?.titulo ?? "").trim(), desc: String((x as SiteCopy["servicos"][0])?.desc ?? "").trim() }))
        .filter((x) => x.titulo);
    return {
      ok: true,
      copy: {
        titulo: String(j.titulo ?? "").replace(/\s*—\s*/g, ", ").trim(),
        subtitulo: String(j.subtitulo ?? "").replace(/\s*—\s*/g, ", ").trim(),
        servicos: items(j.servicos).slice(0, 6),
        passos: items(j.passos).slice(0, 4),
        cta: String(j.cta ?? "Chamar no WhatsApp").trim().slice(0, 60),
      },
    };
  } catch (e) {
    console.error(JSON.stringify({ event: "preview_site_copy_failed", error: errorSummary(e) }));
    return { ok: false, error: "Não foi possível escrever agora. Tente de novo." };
  }
}
