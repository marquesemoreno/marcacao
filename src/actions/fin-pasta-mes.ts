"use server";

import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { recordAudit } from "@/lib/audit-server";
import { getSupabaseServerClient, WHATSAPP_MEDIA_BUCKET } from "@/lib/supabase-server";
import { arquivoPasta, mesAnterior, mesValido, mexeNaPasta } from "@/lib/fin/pasta-mes";

/** Pasta do mês (3c): sobe direto ao Storage privado (fin/<entidade>/pasta/), o servidor confere
 * tamanho e hash e registra. Todos que veem o financeiro baixam; quem lança envia e apaga. */

const isMissingTable = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021";
const isUnique = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
const SHA = /^[0-9a-f]{64}$/;
const hojeBahia = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const JA = "Este arquivo já está na pasta deste mês.";

export type PastaMesData = Awaited<ReturnType<typeof getPastaMes>>;

export async function getPastaMes(mes?: string, entidadeId?: string) {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  const competencia = mes && mesValido(mes) ? mes : mesAnterior(hojeBahia());
  try {
    const arqs = await prisma.finFechamentoArquivo.findMany({ where: { entidadeId: ctx.entidadeId, competencia }, orderBy: { createdAt: "desc" } });
    const nomes = new Map(
      (await prisma.user.findMany({ where: { id: { in: [...new Set(arqs.map((a) => a.enviadoPorUserId).filter((x): x is string => !!x))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]),
    );
    return {
      ok: true as const,
      competencia,
      podeMexer: mexeNaPasta(ctx.papel, !ctx.escritorioId),
      arquivos: arqs.map((a) => ({ id: a.id, nome: a.nomeArquivo, tamanho: a.tamanhoBytes, criadoEm: a.createdAt.toISOString(), por: (a.enviadoPorUserId && nomes.get(a.enviadoPorUserId)) || null })),
    };
  } catch (e) {
    if (isMissingTable(e)) return { ok: false as const, error: "A pasta do mês ainda não foi ativada (migration pendente)." };
    throw e;
  }
}

type Arquivo = { nome: string; tipo: string; tamanho: number; sha256: string; mes: string };
type Falha = { ok: false; error: string };

/** 1º passo: confere permissão, mês, tipo, tamanho e duplicado; devolve a URL de envio. */
export async function iniciarEnvioPasta(a: Arquivo, entidadeId?: string): Promise<{ ok: true; path: string; token: string } | Falha> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  if (!mexeNaPasta(ctx.papel, !ctx.escritorioId)) return { ok: false, error: "Seu papel não envia arquivos para a pasta." };
  if (!mesValido(a.mes)) return { ok: false, error: "Mês inválido." };
  const t = arquivoPasta({ name: a.nome, type: a.tipo, size: a.tamanho });
  if (!t.ok) return { ok: false, error: t.erro };
  if (!SHA.test(a.sha256)) return { ok: false, error: "Arquivo inválido." };
  const ja = await prisma.finFechamentoArquivo.findUnique({ where: { entidadeId_competencia_sha256: { entidadeId: ctx.entidadeId, competencia: a.mes, sha256: a.sha256 } }, select: { id: true } });
  if (ja) return { ok: false, error: JA };
  const supabase = getSupabaseServerClient();
  if (!supabase) return { ok: false, error: "Armazenamento não configurado." };
  const path = `fin/${ctx.entidadeId}/pasta/${a.mes}/${a.sha256.slice(0, 16)}-${Date.now()}.${t.ext}`;
  const { data, error } = await supabase.storage.from(WHATSAPP_MEDIA_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { ok: false, error: "Não deu para preparar o envio. Tente de novo." };
  return { ok: true, path, token: data.token };
}

/** 2º passo: baixa o que subiu, confere tamanho e hash e registra; arquivo diferente é apagado. */
export async function concluirEnvioPasta(a: Arquivo & { path: string }, entidadeId?: string): Promise<{ ok: true } | Falha> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  if (!mexeNaPasta(ctx.papel, !ctx.escritorioId)) return { ok: false, error: "Seu papel não envia arquivos para a pasta." };
  if (!mesValido(a.mes) || !a.path.startsWith(`fin/${ctx.entidadeId}/pasta/${a.mes}/`) || a.path.includes("..")) return { ok: false, error: "Arquivo inválido." };
  const t = arquivoPasta({ name: a.nome, type: a.tipo, size: a.tamanho });
  if (!t.ok) return { ok: false, error: t.erro };
  const supabase = getSupabaseServerClient();
  if (!supabase) return { ok: false, error: "Armazenamento não configurado." };
  const bucket = supabase.storage.from(WHATSAPP_MEDIA_BUCKET);
  const { data: blob, error } = await bucket.download(a.path);
  if (error || !blob) return { ok: false, error: "O arquivo não chegou. Envie de novo." };
  const buffer = Buffer.from(await blob.arrayBuffer());
  if (createHash("sha256").update(buffer).digest("hex") !== a.sha256 || buffer.length !== a.tamanho) {
    await bucket.remove([a.path]).catch(() => {});
    return { ok: false, error: "O arquivo chegou diferente do enviado. Envie de novo." };
  }
  try {
    const r = await prisma.finFechamentoArquivo.create({
      data: { entidadeId: ctx.entidadeId, competencia: a.mes, nomeArquivo: a.nome.slice(0, 120) || "arquivo", mime: a.tipo || "application/octet-stream", tamanhoBytes: buffer.length, storagePath: a.path, sha256: a.sha256, enviadoPorUserId: ctx.userId },
      select: { id: true },
    });
    await prisma.finEvento.create({ data: { entidadeId: ctx.entidadeId, alvo: "FECHAMENTO", alvoId: r.id, evento: "arquivar", para: a.mes, papel: ctx.papel, userId: ctx.userId, motivo: a.nome.slice(0, 120) } });
  } catch (e) {
    if (isUnique(e)) {
      await bucket.remove([a.path]).catch(() => {});
      return { ok: false, error: JA };
    }
    throw e;
  }
  return { ok: true };
}

/** Link temporário (5 min) para baixar com o nome original. */
export async function linkArquivoPasta(id: string, entidadeId?: string): Promise<{ ok: true; url: string } | Falha> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  const a = await prisma.finFechamentoArquivo.findFirst({ where: { id, entidadeId: ctx.entidadeId }, select: { storagePath: true, nomeArquivo: true } });
  if (!a) return { ok: false, error: "Arquivo não encontrado." };
  const supabase = getSupabaseServerClient();
  const { data } = supabase ? await supabase.storage.from(WHATSAPP_MEDIA_BUCKET).createSignedUrl(a.storagePath, 300, { download: a.nomeArquivo }) : { data: null };
  return data?.signedUrl ? { ok: true, url: data.signedUrl } : { ok: false, error: "Arquivo indisponível." };
}

/** Apaga de vez: tira do armazenamento e do banco; o histórico guarda quem apagou o quê. */
export async function apagarArquivoPasta(id: string, entidadeId?: string): Promise<{ ok: true } | Falha> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  if (!mexeNaPasta(ctx.papel, !ctx.escritorioId)) return { ok: false, error: "Seu papel não apaga arquivos da pasta." };
  const a = await prisma.finFechamentoArquivo.findFirst({ where: { id, entidadeId: ctx.entidadeId } });
  if (!a) return { ok: false, error: "Arquivo não encontrado." };
  const supabase = getSupabaseServerClient();
  if (!supabase) return { ok: false, error: "Armazenamento não configurado." };
  const { error } = await supabase.storage.from(WHATSAPP_MEDIA_BUCKET).remove([a.storagePath]);
  if (error) return { ok: false, error: "Não deu para apagar o arquivo. Tente de novo." };
  await prisma.finFechamentoArquivo.delete({ where: { id } });
  await prisma.finEvento.create({ data: { entidadeId: ctx.entidadeId, alvo: "FECHAMENTO", alvoId: id, evento: "apagar_arquivo", de: a.competencia, papel: ctx.papel, userId: ctx.userId, motivo: a.nomeArquivo } });
  await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.pasta.apagar", entity: "FinFechamentoArquivo", entityId: id, before: { competencia: a.competencia, nome: a.nomeArquivo, sha256: a.sha256 }, after: null }).catch(() => {});
  return { ok: true };
}
