"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { recordAudit } from "@/lib/audit-server";
import { atrasadas, faltantesDoMes, situacaoDoMes, sugerirMedia, vencimentoNoMes, type Obrigatoria } from "@/lib/fin/obrigatorias";
import { salvarTitulo } from "./fin-titulos";
import { faltantesDaEntidade, lancadosNoMes } from "@/lib/fin/obrigatorias-server";

/** Contas obrigatórias (Prioridade 2, item 7): cadastro com o valor médio, o aviso "faltou
 * lançar X este mês" e "lançar os faltantes" (viram rascunho com o valor médio). */

type Res = { ok: true; id?: string } | { ok: false; error: string };
const isMissingTable = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021";
const hojeBahia = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const MES = /^\d{4}-\d{2}$/;
const limpar = (s: unknown, max: number) => (typeof s === "string" ? s.trim().slice(0, max) : "");

function revalidar() {
  revalidatePath("/clinic/financeiro", "layout");
  revalidatePath("/bpo", "layout");
}

const SELECT = { id: true, nome: true, contaId: true, contraparteId: true, valorMedioCentavos: true, diaVencimento: true } as const;
const paraObrigatoria = (o: { id: string; nome: string; contaId: string; contraparteId: string | null; valorMedioCentavos: bigint; diaVencimento: number | null }): Obrigatoria => ({
  ...o,
  valorMedioCentavos: Number(o.valorMedioCentavos),
});

/** Cadastros › Contas obrigatórias. */
export async function getObrigatorias(entidadeId?: string) {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  const mes = hojeBahia().slice(0, 7);
  try {
    const [lista, contas, contrapartes] = await Promise.all([
      prisma.finContaObrigatoria.findMany({ where: { entidadeId: ctx.entidadeId, ativo: true }, select: SELECT, orderBy: { nome: "asc" } }),
      prisma.finPlanoConta.findMany({
        where: { aceitaLancamento: true, ativo: true, OR: [{ entidadeId: ctx.entidadeId }, { entidadeId: null }] },
        select: { id: true, entidadeId: true, codigo: true, nome: true, grupoDre: true },
        orderBy: { codigo: "asc" },
      }),
      prisma.finContraparte.findMany({ where: { entidadeId: ctx.entidadeId, ativo: true }, select: { id: true, nome: true }, orderBy: { nome: "asc" } }),
    ]);
    // A conta da própria empresa vence a do modelo padrão de mesmo código.
    const proprias = new Set(contas.filter((c) => c.entidadeId).map((c) => c.codigo));
    const plano = contas.filter((c) => c.entidadeId || !proprias.has(c.codigo)).filter((c) => c.grupoDre !== "RECEITA_BRUTA" && c.grupoDre !== "TRANSFERENCIA");
    const obr = lista.map(paraObrigatoria);
    const { faltantes, emAprovacao } = situacaoDoMes(obr, await lancadosNoMes(ctx.entidadeId, mes));
    const emAprov = new Set(emAprovacao.map((o) => o.id));
    const atrasa = new Set(atrasadas(faltantes, mes, hojeBahia()).map((o) => o.id));
    const falta = new Set(faltantes.map((o) => o.id));
    const nomeConta = new Map(plano.map((c) => [c.id, `${c.codigo} · ${c.nome}`]));
    const nomeContra = new Map(contrapartes.map((c) => [c.id, c.nome]));
    return {
      ok: true as const,
      mes,
      itens: obr.map((o) => ({ ...o, conta: nomeConta.get(o.contaId) ?? "conta removida", contraparte: o.contraparteId ? (nomeContra.get(o.contraparteId) ?? null) : null, falta: falta.has(o.id), emAprovacao: emAprov.has(o.id), atrasada: atrasa.has(o.id) })),
      contas: plano.map((c) => ({ id: c.id, rotulo: `${c.codigo} · ${c.nome}` })),
      contrapartes,
    };
  } catch (e) {
    if (isMissingTable(e)) return { ok: false as const };
    throw e;
  }
}

/** Média dos últimos 3 meses (com valor) do que foi lançado nesta conta/fornecedor ou com o nome. */
export async function sugerirValorMedio(input: { nome: string; contaId: string; contraparteId: string | null }, entidadeId?: string): Promise<{ centavos: number | null }> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  const hoje = hojeBahia();
  const [y, m] = hoje.slice(0, 7).split("-").map(Number);
  const meses = Array.from({ length: 6 }, (_, i) => new Date(Date.UTC(y, m - 7 + i, 1)).toISOString().slice(0, 7));
  const aps = await prisma.finTituloApropriacao.findMany({
    where: {
      entidadeId: ctx.entidadeId,
      competencia: { in: meses.map((x) => new Date(`${x}-01T00:00:00Z`)) },
      rateio: { contaId: String(input.contaId), titulo: { natureza: "PAGAR", etapa: { not: "CANCELADO" } } },
    },
    select: { competencia: true, valorCentavos: true, rateio: { select: { contaId: true, titulo: { select: { contraparteId: true, descricao: true } } } } },
  });
  const alvo: Obrigatoria = { id: "x", nome: limpar(input.nome, 120), contaId: String(input.contaId), contraparteId: input.contraparteId || null, valorMedioCentavos: 0, diaVencimento: null };
  const porMes = meses.map((x) =>
    aps
      .filter((a) => a.competencia.toISOString().slice(0, 7) === x)
      .filter((a) => faltantesDoMes([alvo], [{ contaId: a.rateio.contaId, contraparteId: a.rateio.titulo.contraparteId, descricao: a.rateio.titulo.descricao }]).length === 0)
      .reduce((s, a) => s + Number(a.valorCentavos), 0),
  );
  return { centavos: sugerirMedia(porMes) };
}

export async function salvarObrigatoria(
  input: { id?: string; nome: string; contaId: string; contraparteId: string | null; valorMedioCentavos: number; diaVencimento: number | null },
  entidadeId?: string,
): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  const nome = limpar(input.nome, 120);
  if (!nome) return { ok: false, error: "Dê um nome (ex.: Aluguel, Energia, Contador)." };
  const valor = Math.round(Number(input.valorMedioCentavos));
  if (!Number.isFinite(valor) || valor <= 0) return { ok: false, error: "Informe o valor médio." };
  const dia = input.diaVencimento == null || String(input.diaVencimento) === "" ? null : Math.trunc(Number(input.diaVencimento));
  if (dia != null && (!Number.isFinite(dia) || dia < 1 || dia > 31)) return { ok: false, error: "Dia de vencimento entre 1 e 31." };
  try {
    const [conta, contra] = await Promise.all([
      prisma.finPlanoConta.findFirst({ where: { id: String(input.contaId), aceitaLancamento: true, OR: [{ entidadeId: ctx.entidadeId }, { entidadeId: null }] }, select: { id: true } }),
      input.contraparteId ? prisma.finContraparte.findFirst({ where: { id: String(input.contraparteId), entidadeId: ctx.entidadeId }, select: { id: true } }) : null,
    ]);
    if (!conta) return { ok: false, error: "Escolha a conta do plano." };
    if (input.contraparteId && !contra) return { ok: false, error: "Fornecedor não encontrado." };
    const data = { nome, contaId: conta.id, contraparteId: contra?.id ?? null, valorMedioCentavos: BigInt(valor), diaVencimento: dia };
    let id = input.id;
    if (id) {
      const u = await prisma.finContaObrigatoria.updateMany({ where: { id, entidadeId: ctx.entidadeId }, data });
      if (!u.count) return { ok: false, error: "Conta obrigatória não encontrada." };
    } else {
      id = (await prisma.finContaObrigatoria.create({ data: { ...data, entidadeId: ctx.entidadeId }, select: { id: true } })).id;
    }
    await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.obrigatoria.salvar", entity: "FinContaObrigatoria", entityId: id, before: null, after: { nome, valor } }).catch(() => {});
    revalidar();
    return { ok: true, id };
  } catch (e) {
    if (isMissingTable(e)) return { ok: false, error: "As contas obrigatórias aparecem depois que a atualização do banco (contas obrigatórias) for aplicada." };
    throw e;
  }
}

export async function removerObrigatoria(id: string, entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  const u = await prisma.finContaObrigatoria.updateMany({ where: { id: String(id), entidadeId: ctx.entidadeId }, data: { ativo: false } });
  if (!u.count) return { ok: false, error: "Conta obrigatória não encontrada." };
  await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.obrigatoria.remover", entity: "FinContaObrigatoria", entityId: id, before: null, after: null }).catch(() => {});
  revalidar();
  return { ok: true };
}

/** "Lançar os faltantes": cada obrigatória que falta no mês vira conta a pagar em rascunho, com
 * o valor médio, para a gestão conferir o valor real e enviar. */
export async function lancarFaltantes(mes: string, entidadeId?: string): Promise<{ ok: true; criadas: number; erros: string[] } | { ok: false; error: string }> {
  if (!MES.test(mes ?? "")) return { ok: false, error: "Mês inválido." };
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  const r = await faltantesDaEntidade(ctx.entidadeId, mes);
  if (!r) return { ok: false, error: "As contas obrigatórias aparecem depois que a atualização do banco for aplicada." };
  let criadas = 0;
  const erros: string[] = [];
  for (const o of r.faltantes) {
    const venc = vencimentoNoMes(mes, o.diaVencimento);
    const s = await salvarTitulo(
      {
        descricao: o.nome,
        contraparteId: o.contraparteId,
        documentoNumero: null,
        dataEmissao: `${mes}-01`,
        vencimento: venc,
        forma: null,
        linhaDigitavel: null,
        valorCentavos: o.valorMedioCentavos,
        competenciaInicio: mes,
        meses: 1,
        linhas: [{ contaId: o.contaId, centroCustoId: null, bp: 10_000, valor: null }],
      },
      entidadeId,
    );
    if (s.ok) criadas++;
    else erros.push(`${o.nome}: ${s.error}`);
  }
  return { ok: true, criadas, erros };
}
