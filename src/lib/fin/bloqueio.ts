/** Bloquear saldo (B4b): depois de conciliar e provar "diferença = 0", a conta bancária fica
 * travada até a data — nada entra, sai ou é desconciliado ali. Quem pode liberar abre uma janela
 * de até 24 h, com motivo. O banco repete a regra por trigger. Datas "AAAA-MM-DD". */
import type { FinRole } from "./fin-permissions";

const DIA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const LIBERACAO_MAX_HORAS = 24;

export type ContaBloqueio = { bloqueadoAte: string | null; liberadoAte: Date | null };

export function dataBloqueada(data: string, conta: ContaBloqueio, agora: Date): boolean {
  if (!conta.bloqueadoAte || data > conta.bloqueadoAte) return false;
  return !(conta.liberadoAte && conta.liberadoAte.getTime() > agora.getTime());
}

/** bloquear: sócio, analista ou gestor sem escritório. liberar (desbloquear, recuar, janela): sócio ou gestor sem escritório. */
export function podeMexerNoBloqueio(papel: FinRole | string | null, acao: "bloquear" | "liberar", semEscritorio: boolean): boolean {
  if (papel === "SOCIO") return true;
  if (papel === "GESTOR") return semEscritorio;
  if (papel === "ANALISTA") return acao === "bloquear";
  return false;
}

export function validarBloqueio({
  ate,
  conta,
  hoje,
}: {
  ate: string;
  conta: { bloqueadoAte: string | null; saldoInicialData: string };
  hoje: string;
}): { ok: true; recuo: boolean } | { ok: false; erro: string } {
  if (!DIA.test(ate) || Number.isNaN(Date.parse(`${ate}T00:00:00Z`))) return { ok: false, erro: "Data inválida." };
  if (ate > hoje) return { ok: false, erro: "Não dá para bloquear dias que ainda não passaram." };
  if (ate < conta.saldoInicialData) return { ok: false, erro: "A data é anterior ao saldo inicial da conta." };
  if (conta.bloqueadoAte === ate) return { ok: false, erro: "A conta já está bloqueada até essa data." };
  return { ok: true, recuo: !!conta.bloqueadoAte && ate < conta.bloqueadoAte };
}

export function validarLiberacao({ horas, motivo, agora }: { horas: number; motivo: string; agora: Date }): { ok: true; ate: Date; motivo: string } | { ok: false; erro: string } {
  if (!Number.isInteger(horas) || horas < 1 || horas > LIBERACAO_MAX_HORAS) return { ok: false, erro: `Libere de 1 a ${LIBERACAO_MAX_HORAS} horas.` };
  const m = (motivo ?? "").trim().slice(0, 200);
  if (m.length < 5) return { ok: false, erro: "Escreva o motivo da liberação." };
  return { ok: true, ate: new Date(agora.getTime() + horas * 3600_000), motivo: m };
}
