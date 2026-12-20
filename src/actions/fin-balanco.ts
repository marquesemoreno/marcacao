"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { podeCadastrar } from "@/lib/fin/trava-gestao";
import { recordAudit } from "@/lib/audit-server";
import { fetchBridgeOpenItems } from "@/lib/hospital-bridge";
import { addDays, parseBridgeOpenItems } from "@/lib/fin/open-items";
import { TIPO_ESPERA } from "@/lib/fin/conta-espera";
import { CATEGORIAS_BEM, GRUPOS, depreciacao, montarBalanco, type ItemBalanco } from "@/lib/fin/balanco";

/** Relatórios › Balanço (Prioridade 3, item 16): balanço gerencial de hoje + imobilizado. */
type Res = { ok: true } | { ok: false; error: string };
const isMissingTable = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021";
const SEM_TABELA = "O balanço aparece depois que a atualização do banco (imobilizado e balanço) for aplicada.";
const SEM_PERMISSAO = "O escritório do BPO cuida deste cadastro para a sua clínica.";
const hojeBr = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const revalidar = () => {
  revalidatePath("/clinic/financeiro", "layout");
  revalidatePath("/bpo", "layout");
};
// Etapas em que a conta já está no resultado e ainda não foi paga (mesma régua da DRE, dre-titulos.ts).
const EM_ABERTO = ["APROVADO", "AGENDADO"];

export async function getBalanco(entidadeId?: string) {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  const hoje = hojeBr();
  const mes = hoje.slice(0, 7);
  try {
    const contas = await prisma.finContaBancaria.findMany({ where: { entidadeId: ctx.entidadeId, ativo: true }, select: { id: true, tipo: true, apelido: true, saldoInicialCentavos: true, saldoInicialData: true } });
    const ate = new Date(`${hoje}T00:00:00Z`);
    const [bens, manuais, somas, titulos] = await Promise.all([
      prisma.finBem.findMany({ where: { entidadeId: ctx.entidadeId, ativo: true }, orderBy: { aquisicao: "desc" } }),
      prisma.finBalancoItem.findMany({ where: { entidadeId: ctx.entidadeId }, orderBy: { createdAt: "asc" } }),
      // O saldo inicial já resume o que veio antes dele (como na Conciliação).
      prisma.finMovimento.groupBy({ by: ["contaBancariaId"], where: { entidadeId: ctx.entidadeId, OR: contas.map((c) => ({ contaBancariaId: c.id, dataCaixa: { gte: c.saldoInicialData, lte: ate } })) }, _sum: { valorCentavos: true } }),
      // shortcut: conta parcialmente paga entra pelo valor cheio; trocar por saldo das parcelas se o BPO pedir.
      prisma.finTitulo.groupBy({ by: ["natureza"], where: { entidadeId: ctx.entidadeId, etapa: { in: EM_ABERTO } }, _sum: { valorCentavos: true } }),
    ]);
    const mov = new Map(somas.map((s) => [s.contaBancariaId, Number(s._sum.valorCentavos ?? 0)]));
    const saldo = (c: (typeof contas)[number]) => Number(c.saldoInicialCentavos) + (mov.get(c.id) ?? 0);
    const itens: ItemBalanco[] = [];

    const bancos = contas.filter((c) => c.tipo !== "CARTAO_CREDITO" && c.tipo !== TIPO_ESPERA).reduce((s, c) => s + saldo(c), 0);
    if (contas.length) itens.push({ grupo: "AC", rotulo: "Caixa e bancos (saldo no Conecta)", centavos: bancos });
    const espera = contas.filter((c) => c.tipo === TIPO_ESPERA).reduce((s, c) => s + saldo(c), 0);
    if (espera) itens.push({ grupo: "AC", rotulo: "Banco a identificar", centavos: espera });
    const cartao = contas.filter((c) => c.tipo === "CARTAO_CREDITO").reduce((s, c) => s + saldo(c), 0);
    if (cartao) itens.push({ grupo: "PC", rotulo: "Cartão de crédito", centavos: -cartao });

    // Em aberto no sistema da clínica: todo o futuro e até 2 anos para trás (como a carteira).
    let ponte: "ok" | "sem" | "falhou" = "sem";
    if (ctx.clinicId) {
      const r = await fetchBridgeOpenItems(ctx.clinicId, addDays(hoje, -730), addDays(hoje, 3650)).catch(() => null);
      if (r?.ok) {
        ponte = "ok";
        const abertos = parseBridgeOpenItems(r.data.abertos ?? []).itens;
        const soma = (t: "R" | "P") => abertos.filter((i) => i.tipo === t).reduce((s, i) => s + i.saldoCentavos, 0);
        itens.push({ grupo: "AC", rotulo: "Contas a receber (sistema da clínica)", centavos: soma("R") });
        itens.push({ grupo: "PC", rotulo: "Contas a pagar (sistema da clínica)", centavos: soma("P") });
      } else ponte = "falhou";
    }
    const tit = (n: string) => Number(titulos.find((t) => t.natureza === n)?._sum.valorCentavos ?? 0);
    if (tit("RECEBER")) itens.push({ grupo: "AC", rotulo: "Contas a receber (Conecta)", centavos: tit("RECEBER") });
    if (tit("PAGAR")) itens.push({ grupo: "PC", rotulo: "Contas a pagar aprovadas (Conecta)", centavos: tit("PAGAR") });

    const listaBens = bens.map((b) => {
      const bem = { valorCentavos: Number(b.valorCentavos), residualCentavos: Number(b.residualCentavos), vidaUtilMeses: b.vidaUtilMeses, aquisicao: ymd(b.aquisicao), baixa: b.baixa ? ymd(b.baixa) : null };
      return { id: b.id, descricao: b.descricao, categoria: b.categoria, ...bem, ...depreciacao(bem, mes) };
    });
    const noBalanco = listaBens.filter((b) => b.liquidoCentavos > 0);
    if (noBalanco.length) {
      itens.push({ grupo: "ANC", rotulo: "Imobilizado (custo)", centavos: noBalanco.reduce((s, b) => s + b.valorCentavos, 0) });
      itens.push({ grupo: "ANC", rotulo: "(−) Depreciação acumulada", centavos: -noBalanco.reduce((s, b) => s + b.acumuladaCentavos, 0) });
    }
    for (const m of manuais) itens.push({ grupo: m.grupo as ItemBalanco["grupo"], rotulo: m.descricao, centavos: Number(m.valorCentavos) });

    return {
      ok: true as const,
      hoje,
      ponte,
      balanco: montarBalanco(itens),
      bens: listaBens,
      depreciacaoMesCentavos: noBalanco.filter((b) => b.acumuladaCentavos < b.valorCentavos - b.residualCentavos).reduce((s, b) => s + b.mensalCentavos, 0),
      manuais: manuais.map((m) => ({ id: m.id, grupo: m.grupo, descricao: m.descricao, valorCentavos: Number(m.valorCentavos) })),
      podeEditar: await podeCadastrar(ctx),
    };
  } catch (e) {
    if (isMissingTable(e)) return { ok: false as const, error: SEM_TABELA };
    throw e;
  }
}

export async function salvarBem(
  input: { id?: string | null; descricao: string; categoria: string; aquisicao: string; valorCentavos: number; residualCentavos: number; vidaUtilMeses: number; baixa: string | null },
  entidadeId?: string,
): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  if (!(await podeCadastrar(ctx))) return { ok: false, error: SEM_PERMISSAO };
  const descricao = String(input.descricao ?? "").trim().slice(0, 150);
  const valor = Math.round(Number(input.valorCentavos));
  const residual = Math.round(Number(input.residualCentavos) || 0);
  const vida = Math.round(Number(input.vidaUtilMeses));
  if (!descricao) return { ok: false, error: "Descreva o bem." };
  if (!(input.categoria in CATEGORIAS_BEM)) return { ok: false, error: "Categoria inválida." };
  if (!DATA.test(input.aquisicao ?? "") || (input.baixa && !DATA.test(input.baixa))) return { ok: false, error: "Data inválida." };
  if (input.baixa && input.baixa < input.aquisicao) return { ok: false, error: "A baixa não pode ser antes da compra." };
  if (!(valor > 0) || residual < 0 || residual > valor || !(vida > 0 && vida <= 1200)) return { ok: false, error: "Confira valor, residual e vida útil." };
  const data = {
    descricao,
    categoria: input.categoria,
    aquisicao: new Date(`${input.aquisicao}T00:00:00Z`),
    valorCentavos: BigInt(valor),
    residualCentavos: BigInt(residual),
    vidaUtilMeses: vida,
    baixa: input.baixa ? new Date(`${input.baixa}T00:00:00Z`) : null,
    atualizadoPor: ctx.userId,
  };
  try {
    if (input.id) {
      const u = await prisma.finBem.updateMany({ where: { id: input.id, entidadeId: ctx.entidadeId, ativo: true }, data });
      if (!u.count) return { ok: false, error: "Bem não encontrado." };
    } else await prisma.finBem.create({ data: { ...data, entidadeId: ctx.entidadeId } });
  } catch (e) {
    if (isMissingTable(e)) return { ok: false, error: SEM_TABELA };
    throw e;
  }
  revalidar();
  return { ok: true };
}

/** Bem lançado por engano (venda/descarte é baixa, pelo formulário). */
export async function removerBem(id: string, entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  if (!(await podeCadastrar(ctx))) return { ok: false, error: SEM_PERMISSAO };
  const u = await prisma.finBem.updateMany({ where: { id, entidadeId: ctx.entidadeId, ativo: true }, data: { ativo: false, atualizadoPor: ctx.userId } });
  if (!u.count) return { ok: false, error: "Bem não encontrado." };
  await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.bem.remover", entity: "FinBem", entityId: id, before: null, after: null }).catch(() => {});
  revalidar();
  return { ok: true };
}

export async function salvarItemBalanco(input: { id?: string | null; grupo: string; descricao: string; valorCentavos: number }, entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  if (!(await podeCadastrar(ctx))) return { ok: false, error: SEM_PERMISSAO };
  const descricao = String(input.descricao ?? "").trim().slice(0, 150);
  const valor = Math.round(Number(input.valorCentavos));
  if (!(input.grupo in GRUPOS)) return { ok: false, error: "Grupo inválido." };
  if (!descricao || !Number.isFinite(valor)) return { ok: false, error: "Preencha a descrição e o valor." };
  const data = { grupo: input.grupo, descricao, valorCentavos: BigInt(valor), atualizadoPor: ctx.userId };
  try {
    if (input.id) {
      const u = await prisma.finBalancoItem.updateMany({ where: { id: input.id, entidadeId: ctx.entidadeId }, data });
      if (!u.count) return { ok: false, error: "Item não encontrado." };
    } else await prisma.finBalancoItem.create({ data: { ...data, entidadeId: ctx.entidadeId } });
  } catch (e) {
    if (isMissingTable(e)) return { ok: false, error: SEM_TABELA };
    throw e;
  }
  revalidar();
  return { ok: true };
}

export async function removerItemBalanco(id: string, entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  if (!(await podeCadastrar(ctx))) return { ok: false, error: SEM_PERMISSAO };
  const it = await prisma.finBalancoItem.findFirst({ where: { id, entidadeId: ctx.entidadeId }, select: { descricao: true, valorCentavos: true } });
  if (!it) return { ok: false, error: "Item não encontrado." };
  await prisma.finBalancoItem.delete({ where: { id } });
  await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.balanco_item.remover", entity: "FinBalancoItem", entityId: id, before: { descricao: it.descricao, valor: Number(it.valorCentavos) }, after: null }).catch(() => {});
  revalidar();
  return { ok: true };
}
