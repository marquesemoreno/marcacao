"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { resolveFinClinic } from "@/lib/fin/fin-access";
import { recordAudit } from "@/lib/audit-server";
import { conferirServico, sugerirFicha, type Achado, type Ficha, type Sugestao, type TabelasConferencia } from "@/lib/fin/fiscal-conferencia";
import { conferirNota, lerNfses, tabelasNaData, type NotaLida, type TabelasBrutas, type TabelasNota } from "@/lib/fin/fiscal-nota";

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
  revalidatePath("/clinic/financeiro", "layout");
  revalidatePath("/bpo", "layout");
  return { ok: true as const, saved: entries.length };
}

// ───────────── F3: notas emitidas, lidas do XML ─────────────

/** Tabelas oficiais inteiras, com vigência: cada nota é conferida pela regra do seu dia. */
async function carregarTabelasBrutas(): Promise<{ bruto: TabelasBrutas; versao: number | null }> {
  const [versao, nbs, classif, cclass, reducoes, aliquotas] = await Promise.all([
    prisma.finFiscalVersao.findFirst({ orderBy: { versao: "desc" }, select: { versao: true } }),
    prisma.finFiscalNbs.findMany({ select: { codigo: true, descricao: true, inicio: true, fim: true } }),
    prisma.finFiscalNbsClassificacao.findMany({ select: { nbs: true, itemLc116: true, cclasstrib: true, inicio: true, fim: true } }),
    prisma.finFiscalCClassTrib.findMany({ select: { codigo: true, cst: true, inicio: true, fim: true } }),
    prisma.finFiscalReducao.findMany({ where: { tributo: { in: ["CBS", "IBS_UF", "IBS_MUN"] } } }),
    prisma.finFiscalAliquotaRef.findMany({ where: { ente: "" } }),
  ]);
  return {
    versao: versao?.versao ?? null,
    bruto: {
      nbs: nbs.map((n) => ({ codigo: n.codigo, descricao: n.descricao, inicio: ymd(n.inicio)!, fim: ymd(n.fim) })),
      classif: classif.map((c) => ({ nbs: c.nbs, itemLc116: c.itemLc116, cclasstrib: c.cclasstrib.trim(), inicio: ymd(c.inicio)!, fim: ymd(c.fim) })),
      cclasstrib: cclass.map((c) => ({ codigo: c.codigo.trim(), cst: c.cst.trim(), inicio: ymd(c.inicio)!, fim: ymd(c.fim) })),
      reducoes: reducoes.map((r) => ({ cclasstrib: r.cclasstrib.trim(), tributo: r.tributo, percentual: Number(r.percentual), inicio: ymd(r.inicio)!, fim: ymd(r.fim) })),
      aliquotas: aliquotas.map((a) => ({ tributo: a.tributo, aliquota: Number(a.aliquota), inicio: ymd(a.inicio)!, fim: ymd(a.fim) })),
    },
  };
}

const MAX_ARQUIVOS = 100;
const MAX_BYTES = 2_000_000;
const soDigitos = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

/** Lê os XMLs de NFS-e emitidas, guarda a nota (sem dados do paciente) e confere cada uma na
 * regra da data dela. Reenviar a mesma nota só atualiza: a chave é única por empresa. */
export async function importarNotasXml(arquivos: { nome: string; xml: string }[], entidadeId?: string) {
  const { clinicId, userId } = await resolveFinClinic(entidadeId, "fin.lancar");
  if (!Array.isArray(arquivos) || arquivos.length === 0) return { ok: false as const, error: "Nenhum arquivo." };
  if (arquivos.length > MAX_ARQUIVOS) return { ok: false as const, error: `Envie no máximo ${MAX_ARQUIVOS} arquivos por vez.` };

  const erros: string[] = [];
  const lidas: NotaLida[] = [];
  for (const a of arquivos) {
    const nome = String(a?.nome ?? "arquivo").slice(0, 120);
    if (typeof a?.xml !== "string" || !a.xml || a.xml.length > MAX_BYTES) {
      erros.push(`${nome}: arquivo grande demais ou vazio.`);
      continue;
    }
    try {
      const notas = lerNfses(a.xml);
      if (!notas.length) erros.push(`${nome}: não é uma NFS-e nacional.`);
      lidas.push(...notas);
    } catch (e) {
      erros.push(`${nome}: ${e instanceof Error ? e.message : "XML inválido."}`);
    }
  }

  let carga: Awaited<ReturnType<typeof carregarTabelasBrutas>>;
  try {
    carga = await carregarTabelasBrutas();
  } catch (e) {
    if (isMissingTable(e)) return { ok: false as const, error: "Falta aplicar a atualização do banco do módulo fiscal." };
    throw e;
  }
  if (!carga.versao) return { ok: false as const, error: "As tabelas oficiais da Receita ainda não foram carregadas." };

  const clinic = await prisma.clinic.findUniqueOrThrow({ where: { id: clinicId }, select: { name: true, cnpj: true } });
  const cnpj = soDigitos(clinic.cnpj);
  const daEmpresa = lidas.filter((n) => {
    if (cnpj.length === 14 && soDigitos(n.prestadorDocumento) !== cnpj) {
      erros.push(`Nota ${n.numero ?? n.chave}: emitida por outro CNPJ (${n.prestadorDocumento ?? "—"}), não foi importada.`);
      return false;
    }
    return true;
  });

  let entidade: { id: string; regimeTributario: string | null };
  let itens: { id: string; nbs: string | null; cclasstrib: string | null }[];
  try {
    entidade = await prisma.finEntidade.upsert({
      where: { clinicId },
      create: { clinicId, tipo: "CLINICA_PJ", nome: clinic.name, fonteLancamentos: "ERP" },
      update: {},
      select: { id: true, regimeTributario: true },
    });
    itens = await prisma.finItemFiscal.findMany({
      where: { entidadeId: entidade.id, conferidoEm: { not: null }, nbs: { not: null }, cclasstrib: { not: null } },
      select: { id: true, nbs: true, cclasstrib: true },
    });
    await prisma.finNotaFiscal.count({ where: { entidadeId: entidade.id } }); // falha cedo se a migration da F3 faltar
  } catch (e) {
    if (isMissingTable(e)) return { ok: false as const, error: "Falta aplicar a atualização do banco do módulo fiscal." };
    throw e;
  }
  const fichas = itens.length ? new Map<string, Set<string>>() : null;
  const itemPorNbs = new Map<string, string>();
  for (const i of itens) {
    const nbs = i.nbs!;
    const cc = i.cclasstrib!.trim();
    const set = fichas!.get(nbs);
    if (set) set.add(cc);
    else fichas!.set(nbs, new Set([cc]));
    if (!itemPorNbs.has(nbs)) itemPorNbs.set(nbs, i.id);
  }

  let novas = 0;
  let comAchado = 0;
  const tabelasPorDia = new Map<string, TabelasNota>();
  for (const n of daEmpresa) {
    const t = tabelasPorDia.get(n.emissao) ?? tabelasNaData(carga.bruto, n.emissao);
    tabelasPorDia.set(n.emissao, t);
    const achados = conferirNota(n, { regime: entidade.regimeTributario, fichas }, t);
    if (achados.length) comAchado++;
    const dados = {
      modelo: n.modelo,
      numero: n.numero,
      emissao: new Date(`${n.emissao}T00:00:00Z`),
      competencia: n.competencia && /^\d{4}-\d{2}-\d{2}$/.test(n.competencia) ? new Date(`${n.competencia}T00:00:00Z`) : null,
      tomadorTipo: n.tomadorTipo,
      tomadorDocumento: n.tomadorDocumento,
      tomadorNome: n.tomadorNome?.slice(0, 200) ?? null,
      valorTotalCentavos: BigInt(n.valorServicoCentavos),
      issCentavos: BigInt(n.issCentavos),
      issRetido: n.issRetido,
      cbsCentavos: BigInt(n.cbsCentavos),
      ibsUfCentavos: BigInt(n.ibsUfCentavos),
      ibsMunCentavos: BigInt(n.ibsMunCentavos),
      temGrupoIbscbs: n.temGrupoIbsCbs,
      importadaPorUserId: userId,
    };
    await prisma.$transaction(async (tx) => {
      const existente = await tx.finNotaFiscal.findUnique({ where: { entidadeId_chave: { entidadeId: entidade.id, chave: n.chave } }, select: { id: true } });
      const nota = existente
        ? await tx.finNotaFiscal.update({ where: { id: existente.id }, data: dados, select: { id: true } })
        : await tx.finNotaFiscal.create({ data: { entidadeId: entidade.id, chave: n.chave, ...dados }, select: { id: true } });
      if (!existente) novas++;
      await tx.finNotaItem.deleteMany({ where: { notaId: nota.id } });
      await tx.finNotaItem.create({
        data: {
          notaId: nota.id,
          numero: 1,
          itemFiscalId: (n.nbs && itemPorNbs.get(n.nbs)) || null,
          descricao: n.descricao,
          nbs: n.nbs,
          itemLc116: n.itemLc116,
          cst: n.cst,
          cclasstrib: n.cclasstrib,
          baseCentavos: BigInt(n.baseCentavos),
          aliquotaCbsBp: n.aliquotaCbsBp,
          aliquotaIbsUfBp: n.aliquotaIbsUfBp,
          aliquotaIbsMunBp: n.aliquotaIbsMunBp,
          reducaoCbsBp: n.reducaoCbsBp,
          reducaoIbsUfBp: n.reducaoIbsUfBp,
          reducaoIbsMunBp: n.reducaoIbsMunBp,
          cbsCentavos: BigInt(n.cbsCentavos),
          ibsUfCentavos: BigInt(n.ibsUfCentavos),
          ibsMunCentavos: BigInt(n.ibsMunCentavos),
        },
      });
      await tx.finFiscalAchado.deleteMany({ where: { notaId: nota.id, tipo: "NOTA" } });
      if (achados.length)
        await tx.finFiscalAchado.createMany({
          data: achados.map((a) => ({
            entidadeId: entidade.id,
            tipo: "NOTA",
            regra: a.regra,
            nivel: a.nivel,
            competencia: (n.competencia ?? n.emissao).slice(0, 7),
            notaId: nota.id,
            texto: a.texto,
            impactoCentavos: a.impactoCentavos != null ? BigInt(a.impactoCentavos) : null,
            premissas: { data: n.emissao, aliquotaBp: t.aliquotaBp },
            baseFiscalVersao: carga.versao,
          })),
        });
    });
  }

  await recordAudit({
    clinicId,
    userId,
    action: "fin.fiscal.notas.import",
    entity: "FinNotaFiscal",
    entityId: entidade.id,
    before: null,
    after: { arquivos: arquivos.length, notas: daEmpresa.length, novas, comAchado, erros: erros.length },
  }).catch(() => {});
  revalidatePath("/clinic/financeiro", "layout");
  revalidatePath("/bpo", "layout");
  return { ok: true as const, lidas: daEmpresa.length, novas, comAchado, erros };
}

export type NotaResumo = {
  id: string;
  numero: string | null;
  emissao: string;
  tomadorTipo: string | null;
  tomadorNome: string | null;
  valorCentavos: number;
  cbsIbsCentavos: number;
  descricao: string | null;
  cclasstrib: string | null;
  achados: { regra: string; nivel: string; texto: string; impactoCentavos: number | null }[];
};

/** Notas emitidas já lidas, com os achados em aberto (as mais recentes primeiro). */
export async function getNotasFiscais(entidadeId?: string) {
  const { clinicId } = await resolveFinClinic(entidadeId, "fin.ver");
  const vazio = { comErro: 0, semGrupo: 0, aMaiorCentavos: 0, divergentes: 0 };
  try {
    const entidade = await prisma.finEntidade.findUnique({ where: { clinicId }, select: { id: true } });
    if (!entidade) return { ok: true as const, total: 0, notas: [] as NotaResumo[], resumo: vazio };
    const [total, notas, grupos, comErro] = await Promise.all([
      prisma.finNotaFiscal.count({ where: { entidadeId: entidade.id } }),
      prisma.finNotaFiscal.findMany({
        where: { entidadeId: entidade.id },
        orderBy: [{ emissao: "desc" }, { numero: "desc" }],
        take: 200,
        select: {
          id: true,
          numero: true,
          emissao: true,
          tomadorTipo: true,
          tomadorNome: true,
          valorTotalCentavos: true,
          cbsCentavos: true,
          ibsUfCentavos: true,
          ibsMunCentavos: true,
          itens: { select: { descricao: true, cclasstrib: true }, take: 1 },
          achados: { where: { status: "ABERTO" }, select: { regra: true, nivel: true, texto: true, impactoCentavos: true } },
        },
      }),
      prisma.finFiscalAchado.groupBy({
        by: ["regra"],
        where: { entidadeId: entidade.id, tipo: "NOTA", status: "ABERTO" },
        _count: { _all: true },
        _sum: { impactoCentavos: true },
      }),
      prisma.finNotaFiscal.count({ where: { entidadeId: entidade.id, achados: { some: { status: "ABERTO", nivel: { in: ["ERRO", "RISCO"] } } } } }),
    ]);
    const g = (regra: string) => grupos.find((x) => x.regra === regra);
    return {
      ok: true as const,
      total,
      resumo: {
        comErro,
        semGrupo: g("SEM_GRUPO_IBSCBS")?._count._all ?? 0,
        aMaiorCentavos: Number(g("PAGANDO_A_MAIOR")?._sum.impactoCentavos ?? 0),
        divergentes: g("VALOR_DIVERGENTE")?._count._all ?? 0,
      },
      notas: notas.map(
        (n): NotaResumo => ({
          id: n.id,
          numero: n.numero,
          emissao: ymd(n.emissao)!,
          tomadorTipo: n.tomadorTipo,
          tomadorNome: n.tomadorNome,
          valorCentavos: Number(n.valorTotalCentavos),
          cbsIbsCentavos: Number(n.cbsCentavos + n.ibsUfCentavos + n.ibsMunCentavos),
          descricao: n.itens[0]?.descricao ?? null,
          cclasstrib: n.itens[0]?.cclasstrib?.trim() ?? null,
          achados: n.achados.map((a) => ({ regra: a.regra, nivel: a.nivel, texto: a.texto, impactoCentavos: a.impactoCentavos != null ? Number(a.impactoCentavos) : null })),
        }),
      ),
    };
  } catch (e) {
    if (isMissingTable(e)) return { ok: false as const, reason: "migration" as const };
    throw e;
  }
}
