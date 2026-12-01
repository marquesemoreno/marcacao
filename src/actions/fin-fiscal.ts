"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { resolveFinClinic } from "@/lib/fin/fin-access";
import { recordAudit } from "@/lib/audit-server";
import { conferirServico, sugerirFicha, type Achado, type Ficha, type Sugestao, type TabelasConferencia } from "@/lib/fin/fiscal-conferencia";

/** Data de hoje em Brasília (AAAA-MM-DD). */
const hojeBr = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const isMissingTable = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021";
/** Procedimentos lidos do ERP vêm como "NOME — Clínica X (Bridge)". */
const nomeLimpo = (nome: string) => nome.replace(/\s+—\s+.*\(Bridge\)\s*$/, "").trim();

/** Tabelas oficiais (F1) na forma que a conferência usa, vigentes na data. */
async function carregarTabelas(data: string): Promise<{ tabelas: TabelasConferencia; versao: { codigo: string; publicadaEm: string } | null; descricaoNbs: Map<string, string> }> {
  const dia = new Date(`${data}T00:00:00Z`);
  const [versao, nbs, classif, reducoes, aliquotas] = await Promise.all([
    prisma.finFiscalVersao.findFirst({ orderBy: { versao: "desc" } }),
    prisma.finFiscalNbs.findMany({ select: { codigo: true, descricao: true, inicio: true, fim: true } }),
    prisma.finFiscalNbsClassificacao.findMany({ select: { nbs: true, itemLc116: true, cclasstrib: true, inicio: true, fim: true } }),
    prisma.finFiscalReducao.findMany({
      where: { tributo: "CBS", inicio: { lte: dia }, OR: [{ fim: null }, { fim: { gte: dia } }], cclasstribInicio: { lte: dia } },
      orderBy: { cclasstribInicio: "asc" },
    }),
    prisma.finFiscalAliquotaRef.findMany({ where: { ente: "", inicio: { lte: dia }, OR: [{ fim: null }, { fim: { gte: dia } }] } }),
  ]);
  const reducaoBp: Record<string, number> = {};
  for (const r of reducoes) reducaoBp[r.cclasstrib.trim()] = Math.round(Number(r.percentual) * 100); // a vigência mais nova sobrescreve
  const aliquotaRefBp = aliquotas.filter((a) => a.tributo !== "IS").reduce((s, a) => s + Math.round(Number(a.aliquota) * 100), 0);
  return {
    versao: versao ? { codigo: versao.codigo, publicadaEm: ymd(versao.publicadaEm)! } : null,
    descricaoNbs: new Map(nbs.map((n) => [n.codigo, n.descricao])),
    tabelas: {
      nbs: nbs.map((n) => ({ codigo: n.codigo, descricao: n.descricao, inicio: ymd(n.inicio)!, fim: ymd(n.fim) })),
      classif: classif.map((c) => ({ nbs: c.nbs, itemLc116: c.itemLc116, cclasstrib: c.cclasstrib.trim(), inicio: ymd(c.inicio)!, fim: ymd(c.fim) })),
      reducaoBp,
      aliquotaRefBp,
    },
  };
}

export type LinhaFiscal = {
  clinicProcedureId: string;
  nome: string;
  tuss: string | null;
  precoCentavos: number;
  salvo: (Ficha & { conferidoEm: string | null }) | null;
  sugestao: Sugestao | null;
  achados: Achado[];
};

/** Base de medida do impacto mostrado na tela: R$ 1.000 faturados. */
const BASE_IMPACTO = 100_000;

/** Relatórios › Fiscal: a ficha fiscal (NBS, item do ISS, cClassTrib) de cada procedimento da
 * clínica, conferida contra as tabelas oficiais da reforma. */
export async function getFichaFiscal(entidadeId?: string) {
  const { clinicId, userId } = await resolveFinClinic(entidadeId, "fin.ver");
  const data = hojeBr();

  let carga: Awaited<ReturnType<typeof carregarTabelas>>;
  let salvos: { clinicProcedureId: string | null; nbs: string | null; itemLc116: string | null; cclasstrib: string | null; conferidoEm: Date | null }[];
  try {
    carga = await carregarTabelas(data);
    const entidade = await prisma.finEntidade.findUnique({ where: { clinicId }, select: { id: true } });
    salvos = entidade
      ? await prisma.finItemFiscal.findMany({
          where: { entidadeId: entidade.id, clinicProcedureId: { not: null } },
          select: { clinicProcedureId: true, nbs: true, itemLc116: true, cclasstrib: true, conferidoEm: true },
        })
      : [];
  } catch (e) {
    if (isMissingTable(e)) return { ok: false as const, reason: "migration" as const };
    throw e;
  }
  if (!carga.versao) return { ok: false as const, reason: "sem_tabelas" as const };

  const porProc = new Map(salvos.map((s) => [s.clinicProcedureId!, s]));
  const procs = await prisma.clinicProcedure.findMany({
    where: { clinicId },
    select: { id: true, price: true, procedure: { select: { name: true, tussCode: true } } },
    orderBy: { procedure: { name: "asc" } },
    take: 500,
  });

  const linhas: LinhaFiscal[] = procs.map((p) => {
    const nome = nomeLimpo(p.procedure.name);
    const s = porProc.get(p.id);
    const salvo = s ? { nbs: s.nbs, itemLc116: s.itemLc116, cclasstrib: s.cclasstrib?.trim() ?? null, conferidoEm: s.conferidoEm?.toISOString() ?? null } : null;
    return {
      clinicProcedureId: p.id,
      nome,
      tuss: p.procedure.tussCode,
      precoCentavos: Math.round(Number(p.price) * 100),
      salvo,
      sugestao: sugerirFicha({ nome, tuss: p.procedure.tussCode }, data, carga.tabelas),
      achados: salvo ? conferirServico(salvo, data, carga.tabelas, BASE_IMPACTO) : [],
    };
  });

  // Opções para os campos da tela: NBS de saúde + as já usadas, com a descrição oficial.
  const usadas = new Set(linhas.flatMap((l) => [l.salvo?.nbs, l.sugestao?.nbs]).filter(Boolean) as string[]);
  const opcoesNbs = carga.tabelas.nbs
    .filter((n) => n.codigo.length === 9 && (n.codigo.startsWith("1230") || usadas.has(n.codigo)) && (!n.fim || n.fim >= data))
    .map((n) => ({ codigo: n.codigo, descricao: n.descricao }));
  const itensPorNbs: Record<string, string[]> = {};
  const cclassPorNbs: Record<string, string[]> = {};
  for (const c of carga.tabelas.classif) {
    if (c.inicio > data || (c.fim && c.fim < data) || !opcoesNbs.some((n) => n.codigo === c.nbs)) continue;
    (itensPorNbs[c.nbs] ??= []).includes(c.itemLc116) || itensPorNbs[c.nbs].push(c.itemLc116);
    (cclassPorNbs[c.nbs] ??= []).includes(c.cclasstrib) || cclassPorNbs[c.nbs].push(c.cclasstrib);
  }

  await recordAudit({ clinicId, userId, action: "owner_panel.view", entity: "Clinic", entityId: clinicId, before: null, after: { aba: "fiscal" } }).catch(() => {});
  return {
    ok: true as const,
    data,
    versao: carga.versao,
    aliquotaRefBp: carga.tabelas.aliquotaRefBp,
    baseImpactoCentavos: BASE_IMPACTO,
    linhas,
    opcoes: { nbs: opcoesNbs, itensPorNbs, cclassPorNbs },
  };
}

export type FichaInput = {
  clinicProcedureId: string;
  nbs: string;
  itemLc116: string;
  cclasstrib: string;
  /** "TABELA" quando o usuário aceitou a sugestão sem mudar; "ANALISTA" quando digitou. */
  sugeridoPor: "TABELA" | "ANALISTA";
};

/** Salva fichas e marca como conferidas por quem salvou (salvar = conferir). Os códigos têm de
 * existir nas tabelas oficiais; a combinação pode estar errada de propósito — aí a tela acusa. */
export async function saveFichasFiscais(entries: FichaInput[], entidadeId?: string) {
  const { clinicId, userId } = await resolveFinClinic(entidadeId, "fin.lancar");
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > 500) return { ok: false as const, error: "Nada para salvar." };
  for (const e of entries) {
    if (typeof e?.clinicProcedureId !== "string" || !e.clinicProcedureId) return { ok: false as const, error: "Serviço inválido." };
    if (!/^\d{9}$/.test(e.nbs ?? "")) return { ok: false as const, error: `NBS deve ter 9 dígitos (${e.nbs || "vazio"}).` };
    if (!/^\d{1,2}\.\d{2}$/.test(e.itemLc116 ?? "")) return { ok: false as const, error: `Item do ISS no formato 4.03 (${e.itemLc116 || "vazio"}).` };
    if (!/^\d{6}$/.test(e.cclasstrib ?? "")) return { ok: false as const, error: `cClassTrib deve ter 6 dígitos (${e.cclasstrib || "vazio"}).` };
    if (e.sugeridoPor !== "TABELA" && e.sugeridoPor !== "ANALISTA") return { ok: false as const, error: "Origem inválida." };
  }

  const nbsSet = [...new Set(entries.map((e) => e.nbs))];
  const ccSet = [...new Set(entries.map((e) => e.cclasstrib))];
  const [nbsOk, ccOk, procs] = await Promise.all([
    prisma.finFiscalNbs.findMany({ where: { codigo: { in: nbsSet } }, select: { codigo: true } }),
    prisma.finFiscalCClassTrib.findMany({ where: { codigo: { in: ccSet } }, select: { codigo: true } }),
    prisma.clinicProcedure.findMany({ where: { clinicId, id: { in: entries.map((e) => e.clinicProcedureId) } }, select: { id: true, procedure: { select: { name: true, tussCode: true } } } }),
  ]);
  const nbsExiste = new Set(nbsOk.map((n) => n.codigo));
  const ccExiste = new Set(ccOk.map((c) => c.codigo.trim()));
  const proc = new Map(procs.map((p) => [p.id, p]));
  for (const e of entries) {
    if (!proc.has(e.clinicProcedureId)) return { ok: false as const, error: "Serviço não é desta clínica." };
    if (!nbsExiste.has(e.nbs)) return { ok: false as const, error: `NBS ${e.nbs} não existe na tabela oficial.` };
    if (!ccExiste.has(e.cclasstrib)) return { ok: false as const, error: `cClassTrib ${e.cclasstrib} não existe na tabela oficial.` };
  }

  const clinic = await prisma.clinic.findUniqueOrThrow({ where: { id: clinicId }, select: { name: true } });
  const agora = new Date();
  const entidadeIdFinal = await prisma.$transaction(async (tx) => {
    const entidade = await tx.finEntidade.upsert({
      where: { clinicId },
      create: { clinicId, tipo: "CLINICA_PJ", nome: clinic.name, fonteLancamentos: "ERP" },
      update: {},
      select: { id: true },
    });
    for (const e of entries) {
      const p = proc.get(e.clinicProcedureId)!;
      const dados = {
        nbs: e.nbs,
        itemLc116: e.itemLc116,
        cclasstrib: e.cclasstrib,
        tuss: p.procedure.tussCode,
        sugeridoPor: e.sugeridoPor,
        conferidoPorUserId: userId,
        conferidoEm: agora,
      };
      await tx.finItemFiscal.upsert({
        where: { entidadeId_clinicProcedureId: { entidadeId: entidade.id, clinicProcedureId: e.clinicProcedureId } },
        create: { entidadeId: entidade.id, clinicProcedureId: e.clinicProcedureId, nome: p.procedure.name.slice(0, 300), ...dados },
        update: dados,
      });
    }
    return entidade.id;
  });

  await recordAudit({
    clinicId,
    userId,
    action: "fin.fiscal.save",
    entity: "FinItemFiscal",
    entityId: entidadeIdFinal,
    before: null,
    after: { itens: entries.map((e) => ({ id: e.clinicProcedureId, nbs: e.nbs, item: e.itemLc116, cclasstrib: e.cclasstrib })) },
  }).catch(() => {});
  revalidatePath("/clinic/relatorio");
  revalidatePath("/bpo", "layout");
  return { ok: true as const, saved: entries.length };
}
