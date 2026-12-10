"use server";

import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { getSupabaseServerClient, WHATSAPP_MEDIA_BUCKET } from "@/lib/supabase-server";
import { mesValido } from "@/lib/fin/pasta-mes";
import { CAB_CAIXA, CAB_COMPETENCIA, csv, docContato, linhasCaixa, linhasCompetencia, nomesUnicos, type ApExport } from "@/lib/fin/exportar-contador";

/** 3e: planilhas do mês para o contador; no pacote, também links (5 min) dos arquivos da pasta,
 * que o navegador junta num .zip (a resposta da Vercel não aguenta arquivos grandes). */

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const titulo = {
  select: {
    descricao: true,
    documentoNumero: true,
    contraparte: { select: { nome: true, documento: true, cpfFinal: true } },
    rateios: { orderBy: { ordem: "asc" as const }, select: { valorCentavos: true, conta: { select: { codigo: true, nome: true } }, centroCusto: { select: { nome: true } } } },
  },
};
type T = { descricao: string; documentoNumero: string | null; contraparte: { nome: string; documento: string | null; cpfFinal: string | null } | null };
const tituloExport = (t: T) => ({ descricao: t.descricao, documentoNumero: t.documentoNumero, contato: t.contraparte?.nome ?? "", contatoDoc: docContato(t.contraparte) });

function situacao(parcelas: { status: string; vencimento: Date }[]) {
  const vivas = parcelas.filter((p) => p.status !== "CANCELADA");
  const abertas = vivas.filter((p) => p.status !== "QUITADA").sort((a, b) => +a.vencimento - +b.vencimento);
  const status: ApExport["status"] = !abertas.length ? "QUITADO" : abertas.length < vivas.length || abertas.some((p) => p.status === "PARCIAL") ? "PARCIAL" : "ABERTO";
  return { status, vencimento: abertas[0] ? ymd(abertas[0].vencimento) : null };
}

export async function exportarMesContador(mes: string, pacote: boolean, entidadeId?: string) {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  if (!mesValido(mes)) return { ok: false as const, error: "Mês inválido." };
  const [y, mm] = mes.split("-").map(Number);
  const inicio = new Date(`${mes}-01T00:00:00Z`);

  const movs = await prisma.finMovimento.findMany({
    where: { entidadeId: ctx.entidadeId, dataCaixa: { gte: inicio, lte: new Date(Date.UTC(y, mm, 0)) } },
    select: {
      dataCaixa: true,
      tipo: true,
      valorCentavos: true,
      jurosCentavos: true,
      multaCentavos: true,
      descontoCentavos: true,
      descricao: true,
      conta: { select: { apelido: true } },
      conciliacoes: { where: { desfeitaEm: null }, select: { id: true } },
      estorno: { select: { id: true } },
      estornoDeId: true,
      parcela: { select: { titulo } },
      estornoDe: { select: { tipo: true, parcela: { select: { titulo } } } },
    },
    orderBy: [{ dataCaixa: "asc" }, { createdAt: "asc" }],
    take: 20000,
  });
  const caixa = linhasCaixa(
    movs.map((mv) => {
      const t = (mv.parcela ?? mv.estornoDe?.parcela)?.titulo ?? null;
      return {
        data: ymd(mv.dataCaixa),
        banco: mv.conta.apelido,
        tipo: mv.tipo,
        tipoBase: mv.tipo === "ESTORNO" && mv.estornoDe ? mv.estornoDe.tipo : mv.tipo,
        valorCentavos: Number(mv.valorCentavos),
        jurosCentavos: Number(mv.jurosCentavos),
        multaCentavos: Number(mv.multaCentavos),
        descontoCentavos: Number(mv.descontoCentavos),
        descricao: mv.descricao,
        // Pagamento estornado e o estorno se anulam: não há o que bater no extrato (como na Conciliação).
        conciliado: mv.conciliacoes.length > 0 || !!mv.estorno || !!mv.estornoDeId,
        titulo: t && tituloExport(t),
        rateio: (t?.rateios ?? []).map((r) => ({ conta: `${r.conta.codigo} ${r.conta.nome}`, centro: r.centroCusto?.nome ?? null, valorCentavos: Number(r.valorCentavos) })),
      };
    }),
  );

  const aps = await prisma.finTituloApropriacao.findMany({
    where: { entidadeId: ctx.entidadeId, competencia: inicio },
    select: {
      valorCentavos: true,
      rateio: {
        select: {
          conta: { select: { codigo: true, nome: true } },
          centroCusto: { select: { nome: true } },
          titulo: { select: { ...titulo.select, rateios: false, natureza: true, etapa: true, dataEmissao: true, parcelas: { select: { vencimento: true, status: true } } } },
        },
      },
    },
    take: 20000,
  });
  const competencia = linhasCompetencia(
    aps.map(({ valorCentavos, rateio: { conta, centroCusto, titulo: t } }) => ({
      ...tituloExport(t),
      ...situacao(t.parcelas),
      competencia: mes,
      natureza: t.natureza as ApExport["natureza"],
      emissao: ymd(t.dataEmissao),
      conta: `${conta.codigo} ${conta.nome}`,
      centro: centroCusto?.nome ?? null,
      valorCentavos: Number(valorCentavos),
      etapa: t.etapa,
    })),
  );

  const arquivos: { nome: string; url: string }[] = [];
  const faltando: string[] = [];
  if (pacote) {
    const arqs = await prisma.finFechamentoArquivo.findMany({ where: { entidadeId: ctx.entidadeId, competencia: mes }, orderBy: { createdAt: "asc" }, select: { storagePath: true, nomeArquivo: true } });
    const nomes = nomesUnicos(arqs.map((a) => a.nomeArquivo));
    const { data } = arqs.length ? ((await getSupabaseServerClient()?.storage.from(WHATSAPP_MEDIA_BUCKET).createSignedUrls(arqs.map((a) => a.storagePath), 300)) ?? { data: null }) : { data: [] };
    arqs.forEach((a, i) => {
      const url = data?.find((s) => s.path === a.storagePath)?.signedUrl;
      if (url) arquivos.push({ nome: nomes[i], url });
      else faltando.push(nomes[i]);
    });
  }

  return { ok: true as const, caixa: csv(CAB_CAIXA, caixa), competencia: csv(CAB_COMPETENCIA, competencia), arquivos, faltando };
}
