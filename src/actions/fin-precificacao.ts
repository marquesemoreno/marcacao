"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { podeCadastrar } from "@/lib/fin/trava-gestao";
import { recordAudit } from "@/lib/audit-server";
import { analisarPreco, baseDoMes, precoMinimo, type BasePreco } from "@/lib/fin/precificacao";
import { getClinicClosedDays } from "@/lib/clinic-closures-server";
import { availableMinutes, parseRoomHours, type RoomKind } from "@/lib/room-occupancy";
import { getOwnerDre } from "./fin-dre";

/** Precificação de procedimento (Prioridade 3, item 17). */
type Res = { ok: true } | { ok: false; error: string };
const isMissingTable = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021";
const hoje = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const revalidar = () => {
  revalidatePath("/clinic/financeiro", "layout");
  revalidatePath("/bpo", "layout");
};

type Preco = { tabela: string; precoCentavos: number };
const lerPrecos = (raw: unknown): Preco[] =>
  Array.isArray(raw)
    ? raw.flatMap((p) => {
        const t = (p as Record<string, unknown>)?.tabela;
        const v = Number((p as Record<string, unknown>)?.precoCentavos);
        return typeof t === "string" && t.trim() && Number.isFinite(v) && v > 0 ? [{ tabela: t.trim().slice(0, 60), precoCentavos: Math.round(v) }] : [];
      })
    : [];

/** Minutos em que as salas da clínica funcionam no mês (cadastro da Ocupação). */
async function minutosDeSala(clinicId: string, mes: string) {
  const salas = await prisma.clinicRoom.findMany({ where: { clinicId }, select: { id: true, name: true, kind: true, hours: true, procedureKeywords: true, slotMinutes: true } });
  const closedDays = await getClinicClosedDays(clinicId);
  const [y, m] = mes.split("-").map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const dias = Array.from({ length: n }, (_, i) => `${mes}-${String(i + 1).padStart(2, "0")}`);
  return {
    salas: salas.length,
    minutos: salas.reduce((s, r) => s + availableMinutes({ ...r, kind: r.kind as RoomKind, hours: parseRoomHours(r.hours) }, dias, closedDays), 0),
  };
}

const SEM_PERMISSAO = "O escritório do BPO cuida deste cadastro para a sua clínica.";

export async function getPrecificacao(entidadeId?: string) {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  const [y, m] = hoje().split("-").map(Number);
  const mesBase = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);

  let base: (BasePreco & { mes: string; fixosCentavos: number; minutosSala: number; salas: number }) | null = null;
  let semBase: string | null = null;
  if (!ctx.clinicId) semBase = "Sem sistema da clínica ligado, não há DRE para tirar os fixos. A análise sai sem impostos e sem custo de sala.";
  else {
    const [dre, sala] = await Promise.all([getOwnerDre(mesBase, entidadeId).catch(() => null), minutosDeSala(ctx.clinicId, mesBase)]);
    const b = dre?.ok ? baseDoMes(dre.dre.secoes, sala.minutos) : null;
    if (!b) semBase = "Não deu para ler a DRE do último mês fechado. A análise sai sem impostos e sem custo de sala.";
    else {
      base = { ...b, mes: mesBase, minutosSala: sala.minutos, salas: sala.salas };
      if (b.custoMinutoCentavos == null) semBase = "Nenhuma sala com horário cadastrado (Relatório › Ocupação): o custo de sala fica de fora.";
    }
  }
  const b: BasePreco = base ?? { custoMinutoCentavos: null, deducoesBp: 0 };

  try {
    const lista = await prisma.finProcedimento.findMany({ where: { entidadeId: ctx.entidadeId, ativo: true }, orderBy: { nome: "asc" }, take: 300 });
    const procedimentos = lista.map((p) => {
      const proc = { duracaoMin: p.duracaoMin, insumosCentavos: Number(p.insumosCentavos), repasseBp: p.repasseBp, repasseFixoCentavos: Number(p.repasseFixoCentavos) };
      const precos = lerPrecos(p.precos);
      return {
        id: p.id,
        nome: p.nome,
        ...proc,
        margemAlvoBp: p.margemAlvoBp,
        precos: precos.map((x) => ({ ...x, analise: analisarPreco(proc, x.precoCentavos, b) })),
        precoMinimoCentavos: precoMinimo(proc, b, p.margemAlvoBp),
      };
    });
    return { ok: true as const, base, semBase, procedimentos, podeEditar: await podeCadastrar(ctx) };
  } catch (e) {
    if (isMissingTable(e)) return { ok: false as const, error: "A precificação aparece depois que a atualização do banco (procedimentos) for aplicada." };
    throw e;
  }
}

export async function salvarProcedimento(
  input: { id?: string | null; nome: string; duracaoMin: number; insumosCentavos: number; repasseBp: number; repasseFixoCentavos: number; margemAlvoBp: number; precos: Preco[] },
  entidadeId?: string,
): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  if (!(await podeCadastrar(ctx))) return { ok: false, error: SEM_PERMISSAO };
  const nome = String(input.nome ?? "").trim().slice(0, 120);
  const duracao = Math.round(Number(input.duracaoMin));
  const insumos = Math.round(Number(input.insumosCentavos) || 0);
  const repBp = Math.round(Number(input.repasseBp) || 0);
  const repFixo = Math.round(Number(input.repasseFixoCentavos) || 0);
  const alvo = Math.round(Number(input.margemAlvoBp) || 0);
  if (!nome) return { ok: false, error: "Dê um nome ao procedimento." };
  if (!(duracao > 0 && duracao <= 1440)) return { ok: false, error: "Duração em minutos, entre 1 e 1440." };
  if (insumos < 0 || repFixo < 0 || repBp < 0 || repBp > 10_000 || alvo < 0 || alvo > 9_900) return { ok: false, error: "Confira os valores." };
  const precos = lerPrecos(input.precos).slice(0, 30);
  const data = { nome, duracaoMin: duracao, insumosCentavos: BigInt(insumos), repasseBp: repBp, repasseFixoCentavos: BigInt(repFixo), margemAlvoBp: alvo, precos, atualizadoPor: ctx.userId };
  try {
    if (input.id) {
      const u = await prisma.finProcedimento.updateMany({ where: { id: input.id, entidadeId: ctx.entidadeId, ativo: true }, data });
      if (!u.count) return { ok: false, error: "Procedimento não encontrado." };
    } else {
      await prisma.finProcedimento.create({ data: { ...data, entidadeId: ctx.entidadeId } });
    }
  } catch (e) {
    if (isMissingTable(e)) return { ok: false, error: "A precificação aparece depois que a atualização do banco (procedimentos) for aplicada." };
    throw e;
  }
  revalidar();
  return { ok: true };
}

export async function removerProcedimento(id: string, entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  if (!(await podeCadastrar(ctx))) return { ok: false, error: SEM_PERMISSAO };
  const u = await prisma.finProcedimento.updateMany({ where: { id, entidadeId: ctx.entidadeId, ativo: true }, data: { ativo: false, atualizadoPor: ctx.userId } });
  if (!u.count) return { ok: false, error: "Procedimento não encontrado." };
  await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.procedimento.remover", entity: "FinProcedimento", entityId: id, before: null, after: null }).catch(() => {});
  revalidar();
  return { ok: true };
}
