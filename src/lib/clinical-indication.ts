/** Funil clínico (09/12/2026): a recepção anota, na saída, a indicação de exame, procedimento
 * ou cirurgia; a realização é detectada pela agenda (o mesmo paciente volta para um atendimento
 * que não é consulta nem retorno). Puro — testado em clinical-indication.test.ts. Plano em
 * docs/plano-funil-clinico.md. */
import { phoneKey } from "./campaign-report";
import { toCentavos } from "./fin/money";

export const INDICATION_KINDS = ["EXAME", "PROCEDIMENTO", "CIRURGIA"] as const;
export type IndicationKind = (typeof INDICATION_KINDS)[number];
export type IndicationStatus = "ABERTA" | "REALIZADA" | "DESISTIU";

export const INDICATION_LABELS: Record<IndicationKind, string> = {
  EXAME: "Exame",
  PROCEDIMENTO: "Procedimento",
  CIRURGIA: "Cirurgia",
};

/** Abertas há este tanto de dias viram goteira no Caminho do dinheiro. */
export const STALE_DAYS = 30;
/** Quanto a detecção olha para trás na agenda. */
export const LOOKBACK_DAYS = 120;

/** Indicação aberta, como a detecção precisa dela. `sourceKey` = a marcação de onde saiu
 * (chave da Agenda, "BRIDGE:123" ou "LOCAL:abc"). */
export type OpenIndication = { id: string; kind: IndicationKind; phone: string | null; createdDay: string; sourceKey: string };
/** Marcação da agenda (ponte + Conecta, status já resolvido). */
export type AgendaVisit = { key: string; phone: string | null; date: string; kind: "CONSULTA" | "RETORNO" | "EXAME"; status: string };

function normalize(phone: string | null): string | null {
  const d = (phone ?? "").replace(/\D/g, "");
  if (d.length < 10) return null;
  return phoneKey(d.startsWith("55") && d.length >= 12 ? d : `55${d}`);
}

/** Mesmo paciente pelo telefone: sem máscara, com ou sem 55 e com ou sem o 9º dígito. */
export function samePatientPhone(a: string | null, b: string | null): boolean {
  const x = normalize(a);
  return x !== null && x === normalize(b);
}

const NAO_ACONTECEU = new Set(["CANCELLED", "NO_SHOW", "RESCHEDULE"]);

/** Ids das indicações que a agenda mostra realizadas: exame ou procedimento do mesmo paciente,
 * num atendimento que não é consulta nem retorno, do dia da indicação até hoje, que não foi
 * cancelado nem faltou. Uma volta fecha todas as abertas do paciente (a agenda não diz qual
 * pedido foi atendido); cirurgia só fecha à mão. */
export function matchRealizations(indications: OpenIndication[], visits: AgendaVisit[], today: string): string[] {
  const done = visits.filter((v) => v.kind === "EXAME" && !NAO_ACONTECEU.has(v.status) && v.date <= today && normalize(v.phone));
  return indications
    .filter((i) => i.kind !== "CIRURGIA")
    .filter((i) => done.some((v) => v.key !== i.sourceKey && v.date >= i.createdDay && samePatientPhone(i.phone, v.phone)))
    .map((i) => i.id);
}

const dayNumber = (ymd: string) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / 86_400_000;

/** Etapa 4 do Caminho do dinheiro, contada por consulta (uma consulta pode gerar várias
 * indicações). Valor só do que a recepção informou — o ticket médio é de consulta. */
export function countClinicalFunnel(input: {
  consultasAtendidas: number;
  today: string;
  indications: { sourceKey: string; status: IndicationStatus; createdDay: string; valueCentavos: number | null }[];
}) {
  const comIndicacao = new Set(input.indications.map((i) => i.sourceKey));
  const comRealizada = new Set(input.indications.filter((i) => i.status === "REALIZADA").map((i) => i.sourceKey));
  const velhas = input.indications.filter((i) => i.status === "ABERTA" && dayNumber(input.today) - dayNumber(i.createdDay) >= STALE_DAYS);
  const comValor = velhas.filter((i) => i.valueCentavos !== null);
  return {
    consultas: input.consultasAtendidas,
    comIndicacao: comIndicacao.size,
    comRealizada: comRealizada.size,
    abertas30: {
      quantidade: velhas.length,
      valorCentavos: comValor.length ? comValor.reduce((t, i) => t + i.valueCentavos!, 0) : null,
      comValor: comValor.length,
    },
  };
}

/** Teto do valor estimado (R$ 1 milhão) — só para barrar erro de digitação. */
const MAX_VALUE_CENTAVOS = 100_000_000;

/** Valida o que a recepção preencheu. Valor em reais no formato brasileiro ("1.250,50"). */
export function parseIndicationInput(input: { kinds: string[]; description: string; value: string }) {
  const kinds = [...new Set(input.kinds)];
  if (kinds.length === 0) throw new Error("Escolha exame, procedimento ou cirurgia.");
  if (!kinds.every((k): k is IndicationKind => (INDICATION_KINDS as readonly string[]).includes(k))) throw new Error("Tipo de indicação inválido.");
  const description = input.description.trim() || null;
  if (description && description.length > 200) throw new Error("Descrição com no máximo 200 caracteres.");
  const valueText = input.value.trim();
  const valueCentavos = valueText ? toCentavos(valueText) : null;
  if (valueCentavos !== null && (valueCentavos <= 0 || valueCentavos > MAX_VALUE_CENTAVOS)) throw new Error("Valor estimado inválido.");
  return { kinds: kinds as IndicationKind[], description, valueCentavos };
}
