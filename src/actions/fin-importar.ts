"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { recordAudit } from "@/lib/audit-server";
import { decryptToken, encryptToken } from "@/lib/token-crypto";
import { lerCsv } from "@/lib/fin/planilha";
import { conferirContatos } from "@/lib/fin/importar-contatos";

/** 3d-1: importar contatos por planilha CSV. A tela lê o arquivo e manda o texto; o servidor
 * confere de novo na hora de gravar (nunca confia na conferência que a tela mostrou). */

const MAX_TEXTO = 2_000_000;

async function conferir(texto: string, entidadeId: string) {
  const existentes = await prisma.finContraparte.findMany({ where: { entidadeId }, select: { nome: true, documento: true, cpfCifrado: true } });
  return conferirContatos(
    lerCsv(texto),
    existentes.map((e) => {
      let documento = e.documento;
      if (!documento && e.cpfCifrado) {
        try {
          documento = decryptToken(e.cpfCifrado);
        } catch {
          documento = null;
        }
      }
      return { nome: e.nome, documento };
    }),
  );
}

export async function conferirImportacaoContatos(texto: string, entidadeId?: string) {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  if (typeof texto !== "string" || texto.length > MAX_TEXTO) return { erro: "Planilha grande demais (até 2 MB).", linhas: [] };
  const r = await conferir(texto, ctx.entidadeId);
  // A tela não precisa do documento em claro.
  return { erro: r.erro, linhas: r.linhas.map(({ n, status, nome, motivo }) => ({ n, status, nome, motivo })) };
}

export async function importarContatos(texto: string, entidadeId?: string): Promise<{ ok: true; criados: number; pulados: number } | { ok: false; error: string }> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  if (typeof texto !== "string" || texto.length > MAX_TEXTO) return { ok: false, error: "Planilha grande demais (até 2 MB)." };
  const r = await conferir(texto, ctx.entidadeId);
  if (r.erro) return { ok: false, error: r.erro };
  const novos = r.linhas.flatMap((l) => (l.status === "NOVO" && l.dados ? [l.dados] : []));
  if (!novos.length) return { ok: false, error: "Nenhum contato novo para importar." };
  // CNPJ em claro; CPF só cifrado, como no cadastro manual. skipDuplicates: CNPJ gravado agora por outra pessoa.
  const { count } = await prisma.finContraparte.createMany({
    data: novos.map((d) => ({
      entidadeId: ctx.entidadeId,
      tipo: d.tipo,
      nome: d.nome,
      email: d.email,
      telefone: d.telefone,
      ...(d.documento?.tipo === "CNPJ" ? { documento: d.documento.valor } : d.documento ? { cpfCifrado: encryptToken(d.documento.valor), cpfFinal: d.documento.valor.slice(-2) } : {}),
    })),
    skipDuplicates: true,
  });
  await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.contraparte.importar", entity: "FinContraparte", entityId: ctx.entidadeId, before: null, after: { criados: count, linhas: r.linhas.length } }).catch(() => {});
  revalidatePath("/clinic/financeiro", "layout");
  revalidatePath("/bpo", "layout");
  return { ok: true, criados: count, pulados: r.linhas.length - count };
}
