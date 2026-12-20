import { greetingFirstName, toTitleCaseName } from "@/lib/format";

export type BridgeConfirmationInput = {
  patientName: string;
  doctorName: string | null;
  dateFormatted: string;
  time: string | null;
  /** Atendimento por ordem de chegada com horário de referência ("a partir de"): o horário não é
   * fixo, só o ponto de partida daquele paciente na fila. */
  byArrivalOrder?: boolean;
  /** Aviso extra específico da clínica (ex: política de retorno/pagamento da
   * Urolaser) — quem chama decide se manda, não é regra genérica do bridge.
   * Sem isso, cada clínica com bridge (Urolaser, Santa Clara, RC) receberia o
   * mesmo texto de política mesmo tendo regras diferentes. */
  policyNotice?: string;
};

/** Confirmação enviada quando um agendamento é feito pelo bridge (Firebird) —
 * antes disso, nenhuma mensagem automática existia nesse fluxo, e as
 * atendentes digitavam esse texto na mão a cada agendamento.
 *
 * Bug real relatado: essa mensagem reaproveitava o mesmo texto do lembrete D-1
 * (ver bridge-reminder.ts), com "Passando para lembrar..." e o menu "Digite
 * 1/2/3" — sem sentido logo depois de criar o agendamento (o paciente acabou de
 * pedir isso, não faz sentido perguntar se ele quer confirmar/remarcar/cancelar
 * na mesma hora). O menu com opções fica só no lembrete D-1, que é quando faz
 * sentido pedir confirmação de presença.
 *
 * Sem horário marcado (`time` vazio — atendente escolheu o modo "Chegada" no
 * modal, ver schedule-modal.tsx) mostra "Por ordem de chegada" em vez de
 * inventar um horário. */
export function buildBridgeConfirmationMessage(input: BridgeConfirmationInput): string {
  const lines = [
    `Olá${greetingFirstName(input.patientName) ? `, ${greetingFirstName(input.patientName)}` : ""}! Seu agendamento foi realizado:`,
    `📅 Data: ${input.dateFormatted}`,
    input.time && input.byArrivalOrder
      ? `⏰ Horário: a partir das ${input.time} (atendimento por ordem de chegada)`
      : `⏰ Horário: ${input.time || "Por ordem de chegada"}`,
  ];
  if (input.doctorName) {
    lines.push(`👨‍⚕️ Profissional: Dr(a). ${toTitleCaseName(input.doctorName)}`);
  }
  if (input.policyNotice) {
    lines.push("");
    lines.push(`📌 *${input.policyNotice}*`);
  }
  return lines.join("\n");
}

/** Política de retorno/pagamento específica da Urolaser (ver
 * buildBridgeConfirmationMessage) — Santa Clara e RC não usam essa regra, por
 * isso fica isolada aqui em vez de embutida na mensagem genérica. */
export const UROLASER_RETURN_POLICY_NOTICE =
  "As consultas têm o prazo de no máximo 30 dias para retorno, gentileza entrar em contato antes do prazo para agendar. Caso passe do prazo será cobrado uma nova consulta! Formas de pagamento: Dinheiro, Pix, Cartão de Crédito e Débito.";

export const bridgePolicyNotice = (tradeName: string) => (tradeName.includes("Urolaser") ? UROLASER_RETURN_POLICY_NOTICE : undefined);

export type BridgeConfirmationFollowUpInput = {
  address: string | null;
  neighborhood: string | null;
  city: string | null;
};

/** Mandada automaticamente quando o paciente responde "1" (confirmar) — só
 * pra agendamento de origem bridge, no lugar da confirmação com Guia/QR Code
 * do marketplace, que não existe pra esses agendamentos. */
export function buildBridgeConfirmationFollowUp(input: BridgeConfirmationFollowUpInput): string {
  const addressParts = [input.address, input.neighborhood, input.city].filter(Boolean).join(", ");
  if (!addressParts) return "Agradecemos a confirmação!";
  return `Agradecemos a confirmação!\n📍 Te aguardamos no endereço: ${addressParts}`;
}
