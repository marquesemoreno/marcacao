/** Etapas do título a pagar e a alçada de aprovação (B2; ARQUITETURA_BPO_FINANCEIRO.md §4.1–4.3).
 * Uma regra pura decide toda mudança de etapa; a action grava o evento em fin_eventos. */
import type { FinRole } from "./fin-permissions";

export const ETAPAS_PAGAR = ["RASCUNHO", "AGUARDANDO_APROVACAO", "REJEITADO", "APROVADO", "AGENDADO", "PAGO", "CONCILIADO", "CANCELADO"] as const;
export type EtapaPagar = (typeof ETAPAS_PAGAR)[number];
export const ROTULO_ETAPA: Record<EtapaPagar, string> = {
  RASCUNHO: "Rascunho",
  AGUARDANDO_APROVACAO: "Aguardando aprovação",
  REJEITADO: "Rejeitado",
  APROVADO: "Aprovado",
  AGENDADO: "Agendado",
  PAGO: "Pago",
  CONCILIADO: "Conciliado",
  CANCELADO: "Cancelado",
};

const TRANSICOES = {
  RASCUNHO: { enviar_aprovacao: "AGUARDANDO_APROVACAO", aprovar_por_alcada: "APROVADO", aprovar: "APROVADO", cancelar: "CANCELADO" },
  AGUARDANDO_APROVACAO: { aprovar: "APROVADO", rejeitar: "REJEITADO", cancelar: "CANCELADO" },
  REJEITADO: { corrigir: "RASCUNHO", cancelar: "CANCELADO" },
  APROVADO: { agendar: "AGENDADO", pagar: "PAGO", cancelar: "CANCELADO" },
  AGENDADO: { pagar: "PAGO", desagendar: "APROVADO", cancelar: "CANCELADO" },
  PAGO: { conciliar: "CONCILIADO", estornar_pagamento: "APROVADO" },
  CONCILIADO: { desfazer_conciliacao: "PAGO" },
  CANCELADO: {},
} as const satisfies Record<EtapaPagar, Partial<Record<string, EtapaPagar>>>;

export type EventoPagar =
  | "enviar_aprovacao"
  | "aprovar_por_alcada"
  | "aprovar"
  | "rejeitar"
  | "corrigir"
  | "agendar"
  | "desagendar"
  | "pagar"
  | "estornar_pagamento"
  | "conciliar"
  | "desfazer_conciliacao"
  | "cancelar";

export const ROTULO_EVENTO: Record<EventoPagar, string> = {
  enviar_aprovacao: "Enviar para aprovação",
  aprovar_por_alcada: "Aprovado pela alçada",
  aprovar: "Aprovar",
  rejeitar: "Rejeitar",
  corrigir: "Corrigir",
  agendar: "Marcar como agendado",
  desagendar: "Desagendar",
  pagar: "Pagar",
  estornar_pagamento: "Estornar pagamento",
  conciliar: "Conciliar",
  desfazer_conciliacao: "Desfazer conciliação",
  cancelar: "Cancelar",
};

export type PapelFluxo = FinRole | "SISTEMA";

// Quem pode disparar cada evento. GESTOR nos eventos de operação só quando a empresa não tem
// escritório de BPO (a gestão da clínica cuida das próprias contas): ver `semEscritorio`.
const QUEM: Record<EventoPagar, PapelFluxo[]> = {
  enviar_aprovacao: ["SOCIO", "ANALISTA"],
  aprovar_por_alcada: ["SISTEMA"],
  aprovar: ["GESTOR", "SOCIO"],
  rejeitar: ["GESTOR", "SOCIO"],
  corrigir: ["SOCIO", "ANALISTA"],
  agendar: ["SOCIO", "ANALISTA"],
  desagendar: ["SOCIO", "ANALISTA"],
  pagar: ["SOCIO", "ANALISTA", "SISTEMA"],
  estornar_pagamento: ["SOCIO"],
  conciliar: ["SOCIO", "ANALISTA"],
  desfazer_conciliacao: ["SOCIO"],
  cancelar: ["SOCIO", "ANALISTA"],
};
// B4: sem escritório a gestão também paga, estorna e concilia (é a única pessoa no financeiro).
const OPERACAO_DA_GESTAO: EventoPagar[] = ["corrigir", "agendar", "desagendar", "cancelar", "pagar", "estornar_pagamento", "conciliar", "desfazer_conciliacao"];

export type CtxFluxo = {
  socioAprova?: boolean;
  semEscritorio?: boolean;
  temBaixa?: boolean;
  preparadoPor?: string | null;
  userId?: string;
  mesFechado?: boolean;
};

export function transicao({ etapa, evento, papel, ctx = {} }: { etapa: EtapaPagar; evento: EventoPagar; papel: PapelFluxo; ctx?: CtxFluxo }):
  | { ok: true; destino: EtapaPagar }
  | { ok: false; erro: string } {
  const destino = (TRANSICOES[etapa] as Partial<Record<EventoPagar, EtapaPagar>>)[evento];
  if (!destino) return { ok: false, erro: `Não dá para "${ROTULO_EVENTO[evento] ?? evento}" um título ${ROTULO_ETAPA[etapa]?.toLowerCase() ?? etapa}.` };
  const permitido = QUEM[evento].includes(papel) || (papel === "GESTOR" && ctx.semEscritorio && OPERACAO_DA_GESTAO.includes(evento));
  if (!permitido) return { ok: false, erro: "Seu papel não permite esta ação." };
  if (evento === "aprovar" && papel === "SOCIO" && !ctx.socioAprova) return { ok: false, erro: "Esta empresa não delegou aprovação ao escritório." };
  if (evento === "cancelar" && ctx.temBaixa) return { ok: false, erro: "Título com pagamento: estorne o pagamento antes." };
  if (evento === "conciliar" && !ctx.semEscritorio && ctx.preparadoPor && ctx.preparadoPor === ctx.userId) return { ok: false, erro: "Quem lançou o pagamento não concilia: peça a outra pessoa." };
  if (ctx.mesFechado) return { ok: false, erro: "Mês fechado: o ajuste entra no mês aberto." };
  return { ok: true, destino };
}

/** Botões que a tela mostra para este papel nesta etapa (sem os automáticos e os da B4). */
export function acoesPossiveis(etapa: EtapaPagar, papel: PapelFluxo, ctx: CtxFluxo = {}): EventoPagar[] {
  const manuais: EventoPagar[] = ["enviar_aprovacao", "aprovar", "rejeitar", "corrigir", "agendar", "desagendar", "cancelar"];
  return manuais.filter((ev) => {
    if (etapa === "RASCUNHO" && ev === "aprovar") return false; // aprovar o rascunho é via "enviar" (aoEnviar)
    // Gestão sem escritório: o "enviar" dela vira aprovação na hora (aoEnviar → GESTOR).
    if (etapa === "RASCUNHO" && ev === "enviar_aprovacao" && papel === "GESTOR") return !!ctx.semEscritorio;
    return transicao({ etapa, evento: ev, papel, ctx }).ok;
  });
}

// ───────────── Alçada (§4.3) ─────────────

export type Alcada = {
  aprovaSozinhoAteCentavos: number;
  soContraparteConhecida: boolean;
  exige2faAcimaCentavos: number;
  socioAprova: boolean;
};
export const ALCADA_PADRAO: Alcada = { aprovaSozinhoAteCentavos: 0, soContraparteConhecida: true, exige2faAcimaCentavos: 1_000_000, socioAprova: false };

/** O que acontece quando o rascunho é enviado: quem pode aprovar já aprova; abaixo da alçada,
 * o sistema aprova (com o motivo gravado); senão vai para o gestor. */
export function aoEnviar({
  valorCentavos,
  alcada,
  contraparteConhecida,
  papel,
}: {
  valorCentavos: number;
  alcada: Alcada;
  contraparteConhecida: boolean;
  papel: PapelFluxo;
}): { evento: "aprovar"; papel: PapelFluxo; regra: "GESTOR" | "SOCIO_DELEGADO" } | { evento: "aprovar_por_alcada"; papel: "SISTEMA"; regra: "ALCADA" } | { evento: "enviar_aprovacao"; papel: PapelFluxo } {
  if (papel === "GESTOR") return { evento: "aprovar", papel, regra: "GESTOR" };
  if (papel === "SOCIO" && alcada.socioAprova) return { evento: "aprovar", papel, regra: "SOCIO_DELEGADO" };
  if (valorCentavos <= alcada.aprovaSozinhoAteCentavos && (contraparteConhecida || !alcada.soContraparteConhecida))
    return { evento: "aprovar_por_alcada", papel: "SISTEMA", regra: "ALCADA" };
  return { evento: "enviar_aprovacao", papel };
}

/** Aprovação acima do limite pede o código da verificação em duas etapas, na hora. */
export const precisa2fa = (valorCentavos: number, alcada: Alcada) => valorCentavos > alcada.exige2faAcimaCentavos;
