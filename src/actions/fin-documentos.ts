"use server";

import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { recordAudit } from "@/lib/audit-server";
import { getSupabaseServerClient, WHATSAPP_MEDIA_BUCKET } from "@/lib/supabase-server";
import { acharLinhaDigitavel, lerBoleto, type Boleto } from "@/lib/fin/boleto";
import { combinarLeitura, sugestaoTitulo, tipoPorArquivo, transicaoDocumento, type Extraido, type StatusDoc, type EventoDoc, STATUS_DOC } from "@/lib/fin/caixa";
import { lerNfses } from "@/lib/fin/fiscal-nota";
import { lerContaComIa } from "@/lib/fin/caixa-ia";

/** Caixa de entrada do financeiro (B3): foto, PDF ou XML sobe direto ao Storage privado
 * (pasta fin/<entidade>/), o servidor confere o hash, lê (XML > algoritmo do boleto > IA) e
 * deixa a sugestão de conta a pagar pronta. Virar conta é pelo salvarTitulo com documentoId. */

type Res = { ok: true; id?: string; duplicado?: boolean } | { ok: false; error: string; duplicadoId?: string };
const isMissingTable = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021";
const isUnique = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
const SHA = /^[0-9a-f]{64}$/;
const hojeBahia = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const PAPEIS_ENVIAM = new Set(["SOCIO", "ANALISTA", "GESTOR"]);

function revalidar() {
  revalidatePath("/clinic/financeiro", "layout");
  revalidatePath("/bpo", "layout");
}

/** Quem trata a caixa (pedir informação, descartar): o escritório, ou a gestão quando não há escritório. */
const trata = (papel: string, semEscritorio: boolean) => papel === "SOCIO" || papel === "ANALISTA" || (papel === "GESTOR" && semEscritorio);

// ───────────── Leitura da caixa ─────────────

export type CaixaData = Awaited<ReturnType<typeof getCaixaEntrada>>;

export async function getCaixaEntrada(entidadeId?: string) {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  const semEscritorio = !ctx.escritorioId;
  try {
    const [docs, contrapartes] = await Promise.all([
      prisma.finDocumento.findMany({
        where: { entidadeId: ctx.entidadeId, OR: [{ status: { in: ["RECEBIDO", "LIDO", "PENDENTE_INFO"] } }, { createdAt: { gte: new Date(Date.now() - 60 * 86_400_000) } }] },
        orderBy: { createdAt: "desc" },
        take: 200,
      }),
      prisma.finContraparte.findMany({ where: { entidadeId: ctx.entidadeId, ativo: true }, select: { id: true, documento: true, nome: true } }),
    ]);
    const supabase = getSupabaseServerClient();
    const urls = new Map<string, string>();
    if (supabase && docs.length) {
      const { data } = await supabase.storage.from(WHATSAPP_MEDIA_BUCKET).createSignedUrls(
        docs.map((d) => d.storagePath),
        3600,
      );
      for (const u of data ?? []) if (u.path && u.signedUrl) urls.set(u.path, u.signedUrl);
    }
    const hoje = hojeBahia();
    const nomePorId = new Map(contrapartes.map((c) => [c.id, c.nome]));
    return {
      ok: true as const,
      papel: ctx.papel,
      podeEnviar: PAPEIS_ENVIAM.has(ctx.papel),
      podeTratar: trata(ctx.papel, semEscritorio),
      documentos: docs.map((d) => {
        const extraido = (d.extraido ?? null) as Extraido | null;
        const sugestao = extraido ? sugestaoTitulo(extraido, contrapartes, hoje) : null;
        return {
          id: d.id,
          nome: d.nomeArquivo,
          formato: d.formato as "IMAGEM" | "PDF" | "XML",
          status: d.status as StatusDoc,
          criadoEm: d.createdAt.toISOString(),
          url: urls.get(d.storagePath) ?? null,
          extraido,
          confiancaBp: d.confiancaBp,
          avisos: d.avisos,
          pendencia: d.pendenciaTexto,
          descartadoMotivo: d.descartadoMotivo,
          tituloId: d.tituloId,
          sugestao,
          fornecedor: sugestao?.contraparteId ? (nomePorId.get(sugestao.contraparteId) ?? null) : null,
        };
      }),
    };
  } catch (e) {
    if (isMissingTable(e)) return { ok: false as const, reason: "migration" as const };
    throw e;
  }
}

// ───────────── Envio (2 passos: URL assinada → registrar) ─────────────

type Arquivo = { nome: string; tipo: string; tamanho: number; sha256: string };

/** 1º passo: confere tipo/tamanho e se o mesmo arquivo já entrou; devolve a URL de envio. */
export async function iniciarEnvioDocumento(a: Arquivo, entidadeId?: string): Promise<{ ok: true; path: string; token: string } | { ok: false; error: string; duplicadoId?: string }> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  if (!PAPEIS_ENVIAM.has(ctx.papel)) return { ok: false, error: "Seu papel não envia documentos." };
  const t = tipoPorArquivo({ name: a.nome, type: a.tipo, size: a.tamanho });
  if (!t.ok) return { ok: false, error: t.erro };
  if (!SHA.test(a.sha256)) return { ok: false, error: "Arquivo inválido." };
  const ja = await prisma.finDocumento.findUnique({ where: { entidadeId_sha256: { entidadeId: ctx.entidadeId, sha256: a.sha256 } }, select: { id: true } });
  if (ja) return { ok: false, error: "Este arquivo já está na caixa de entrada.", duplicadoId: ja.id };
  const supabase = getSupabaseServerClient();
  if (!supabase) return { ok: false, error: "Armazenamento não configurado." };
  const ext = t.formato === "XML" ? "xml" : t.formato === "PDF" ? "pdf" : (a.tipo.split("/")[1] ?? "jpg").replace("jpeg", "jpg");
  const path = `fin/${ctx.entidadeId}/${a.sha256.slice(0, 16)}-${Date.now()}.${ext}`;
  const { data, error } = await supabase.storage.from(WHATSAPP_MEDIA_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { ok: false, error: "Não deu para preparar o envio. Tente de novo." };
  return { ok: true, path, token: data.token };
}

/** 2º passo: baixa o arquivo enviado, confere tamanho e hash, registra e lê. */
export async function concluirEnvioDocumento(a: Arquivo & { path: string }, entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  if (!PAPEIS_ENVIAM.has(ctx.papel)) return { ok: false, error: "Seu papel não envia documentos." };
  if (!a.path.startsWith(`fin/${ctx.entidadeId}/`) || a.path.includes("..")) return { ok: false, error: "Arquivo inválido." };
  const t = tipoPorArquivo({ name: a.nome, type: a.tipo, size: a.tamanho });
  if (!t.ok) return { ok: false, error: t.erro };
  const supabase = getSupabaseServerClient();
  if (!supabase) return { ok: false, error: "Armazenamento não configurado." };
  const { data: blob, error } = await supabase.storage.from(WHATSAPP_MEDIA_BUCKET).download(a.path);
  if (error || !blob) return { ok: false, error: "O arquivo não chegou. Envie de novo." };
  const buffer = Buffer.from(await blob.arrayBuffer());
  const sha = createHash("sha256").update(buffer).digest("hex");
  if (sha !== a.sha256 || buffer.length !== a.tamanho) {
    await supabase.storage.from(WHATSAPP_MEDIA_BUCKET).remove([a.path]).catch(() => {});
    return { ok: false, error: "O arquivo chegou diferente do enviado. Envie de novo." };
  }
  let id: string;
  try {
    const d = await prisma.finDocumento.create({
      data: {
        entidadeId: ctx.entidadeId,
        canal: "PORTAL",
        formato: t.formato,
        nomeArquivo: a.nome.slice(0, 120) || "documento",
        mime: a.tipo || (t.formato === "XML" ? "text/xml" : "application/octet-stream"),
        tamanhoBytes: buffer.length,
        storagePath: a.path,
        sha256: sha,
        enviadoPorUserId: ctx.userId,
      },
      select: { id: true },
    });
    id = d.id;
  } catch (e) {
    if (isUnique(e)) {
      await supabase.storage.from(WHATSAPP_MEDIA_BUCKET).remove([a.path]).catch(() => {});
      return { ok: false, error: "Este arquivo já está na caixa de entrada." };
    }
    throw e;
  }
  await prisma.finEvento.create({ data: { entidadeId: ctx.entidadeId, alvo: "DOCUMENTO", alvoId: id, evento: "receber", para: "RECEBIDO", papel: ctx.papel, userId: ctx.userId } });
  const status = await lerERegistrar(id, ctx.entidadeId, ctx.clinicId, buffer, t.formato, a.tipo, a.nome);
  revalidar();
  return { ok: true, id, duplicado: status === "DUPLICADO" };
}

/** Lê o arquivo e grava o resultado: LIDO, ou DUPLICADO quando o boleto já está lançado. */
async function lerERegistrar(id: string, entidadeId: string, clinicId: string | null, buffer: Buffer, formato: "IMAGEM" | "PDF" | "XML", mime: string, nome: string): Promise<StatusDoc | null> {
  const hoje = hojeBahia();
  let boleto: Boleto | null = null;
  let nota: ReturnType<typeof lerNfses>[number] | null = null;
  let ia: Awaited<ReturnType<typeof lerContaComIa>> = null;
  const avisosLeitura: string[] = [];

  if (formato === "XML") {
    try {
      const notas = lerNfses(buffer.toString("utf8"));
      nota = notas[0] ?? null;
      if (notas.length > 1) avisosLeitura.push(`O XML tem ${notas.length} notas; só a primeira foi lida.`);
      if (!nota) avisosLeitura.push("XML sem NFS-e no padrão nacional.");
    } catch {
      avisosLeitura.push("Não deu para ler o XML (padrão nacional da NFS-e).");
    }
  } else {
    const entidade = await prisma.finEntidade.findUnique({ where: { id: entidadeId }, select: { nome: true } });
    ia = await lerContaComIa({ buffer, mime, nome, formato }, clinicId, [entidade?.nome ?? ""]);
    if (!ia) avisosLeitura.push("Leitura automática indisponível: preencha os dados à mão.");
    if (ia?.linhaDigitavel) {
      const b = lerBoleto(ia.linhaDigitavel, hoje);
      boleto = b.ok ? b : acharLinhaDigitavel(ia.linhaDigitavel, hoje);
      if (!boleto) avisosLeitura.push("A linha digitável lida não fecha os dígitos: confira no papel.");
    }
  }

  const { extraido, confiancaBp, avisos } = combinarLeitura({ boleto, nota, ia });
  const tipo = nota ? "NFSE" : boleto ? "BOLETO" : ia?.tipo && /^(BOLETO|NFSE|NFE|RECIBO|COMPROVANTE|FATURA_CARTAO|CONTRATO|OUTRO)$/.test(ia.tipo) ? ia.tipo : "OUTRO";

  // Mesmo boleto já lançado nesta empresa, ou já na caixa em outro arquivo (foto e PDF do mesmo boleto).
  let duplicado: string | null = null;
  if (extraido.linhaDigitavel) {
    const [parcela, outroDoc] = await Promise.all([
      prisma.finParcela.findFirst({ where: { linhaDigitavel: extraido.linhaDigitavel, titulo: { entidadeId } }, select: { titulo: { select: { descricao: true } } } }),
      prisma.finDocumento.findFirst({
        where: { entidadeId, id: { not: id }, status: { notIn: ["DESCARTADO", "DUPLICADO"] }, extraido: { path: ["linhaDigitavel"], equals: extraido.linhaDigitavel } },
        select: { nomeArquivo: true },
      }),
    ]);
    if (parcela) duplicado = `Este boleto já foi lançado na conta "${parcela.titulo.descricao}".`;
    else if (outroDoc) duplicado = `Este boleto já está na caixa (arquivo ${outroDoc.nomeArquivo}).`;
  }
  const evento: EventoDoc = duplicado ? "duplicado" : "ler";
  const destino = transicaoDocumento("RECEBIDO", evento);
  if (!destino.ok) return null;
  const guarda = tipo === "NFSE" || tipo === "NFE" ? new Date(`${Number(hoje.slice(0, 4)) + 5}${hoje.slice(4)}T00:00:00Z`) : null;
  await prisma.finDocumento.update({
    where: { id },
    data: {
      tipo,
      extraido: extraido as unknown as Prisma.InputJsonValue,
      confiancaBp,
      avisos: [...(duplicado ? [duplicado] : []), ...avisosLeitura, ...avisos].slice(0, 10),
      status: destino.destino,
      guardaAte: guarda,
    },
  });
  await prisma.finEvento.create({ data: { entidadeId, alvo: "DOCUMENTO", alvoId: id, evento, de: "RECEBIDO", para: destino.destino, papel: "SISTEMA" } });
  return destino.destino;
}

// ───────────── Tratar ─────────────

/** Pedir informação, responder, descartar, restaurar ou ler de novo. */
export async function acaoDocumento(id: string, evento: "pedir_info" | "responder" | "descartar" | "restaurar" | "reler", texto?: string, entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  const semEscritorio = !ctx.escritorioId;
  const d = await prisma.finDocumento.findFirst({ where: { id, entidadeId: ctx.entidadeId } });
  if (!d || !(STATUS_DOC as readonly string[]).includes(d.status)) return { ok: false, error: "Documento não encontrado." };
  const status = d.status as StatusDoc;
  const msg = (texto ?? "").trim().slice(0, 500);

  if (evento === "reler") {
    if (!trata(ctx.papel, semEscritorio)) return { ok: false, error: "Seu papel não permite esta ação." };
    if (status !== "LIDO" && status !== "RECEBIDO") return { ok: false, error: "Só dá para ler de novo um documento que ainda não virou conta." };
    const supabase = getSupabaseServerClient();
    const { data: blob } = supabase ? await supabase.storage.from(WHATSAPP_MEDIA_BUCKET).download(d.storagePath) : { data: null };
    if (!blob) return { ok: false, error: "Arquivo indisponível." };
    await prisma.finDocumento.update({ where: { id }, data: { status: "RECEBIDO" } });
    await lerERegistrar(id, ctx.entidadeId, ctx.clinicId, Buffer.from(await blob.arrayBuffer()), d.formato as "IMAGEM" | "PDF" | "XML", d.mime, d.nomeArquivo);
    revalidar();
    return { ok: true, id };
  }

  // Responder: quem enviou (cliente) ou quem trata. O resto: só quem trata.
  if (evento === "responder" ? !PAPEIS_ENVIAM.has(ctx.papel) : !trata(ctx.papel, semEscritorio)) return { ok: false, error: "Seu papel não permite esta ação." };
  if ((evento === "pedir_info" || evento === "descartar" || evento === "responder") && !msg) return { ok: false, error: evento === "descartar" ? "Diga o motivo." : "Escreva a mensagem." };
  const r = transicaoDocumento(status, evento);
  if (!r.ok) return { ok: false, error: r.erro };

  const data: Prisma.FinDocumentoUpdateInput = { status: r.destino };
  if (evento === "pedir_info") data.pendenciaTexto = msg;
  if (evento === "responder") data.pendenciaTexto = `${d.pendenciaTexto ?? ""}\nResposta: ${msg}`.trim().slice(0, 1500);
  if (evento === "descartar") data.descartadoMotivo = msg;
  if (evento === "restaurar") data.descartadoMotivo = null;
  const n = await prisma.finDocumento.updateMany({ where: { id, status }, data: data as Prisma.FinDocumentoUpdateManyMutationInput });
  if (!n.count) return { ok: false, error: "O documento mudou agora. Recarregue a tela." };
  await prisma.finEvento.create({ data: { entidadeId: ctx.entidadeId, alvo: "DOCUMENTO", alvoId: id, evento, de: status, para: r.destino, papel: ctx.papel, userId: ctx.userId, motivo: msg || null } });
  await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: `fin.documento.${evento}`, entity: "FinDocumento", entityId: id, before: { status }, after: { status: r.destino } }).catch(() => {});
  revalidar();
  return { ok: true, id };
}
