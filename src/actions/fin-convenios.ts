"use server";

import { resolveFinClinic } from "@/lib/fin/fin-access";
import { loadConvenios } from "@/lib/fin/convenios-server";

const hojeBr = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);

/** Financeiro › Convênios: atraso, glosa e guias não enviadas, lidos da ponte. Só gestão. */
export async function getConvenios(entidadeId?: string) {
  const { clinicId } = await resolveFinClinic(entidadeId, "fin.ver");
  const hoje = hojeBr();
  return { hoje, ...(await loadConvenios(clinicId, hoje, { from: `${hoje.slice(0, 7)}-01`, to: hoje })) };
}
