/** Qualidade da IA (tela /clinic/ia, gestão): quanto a IA resolveu sem a equipe precisar
 * entrar. Não existe "gabarito" de acerto, então o sinal é indireto: se ninguém da equipe
 * escreveu ao paciente nas 24 h seguintes à ação da IA, ela deu conta sozinha. Puro — a
 * busca fica em src/actions/ai-quality.ts. Ideia de medir sempre e por período vem do
 * seismometer (Epic, BSD-3); nada do código dele é usado. */

export type AiQualityAction = {
  kind: string;
  summary: string;
  conversationId: string;
  createdAt: Date;
};

/** Mensagem que alguém da equipe mandou ao paciente (painel ou celular da clínica). */
export type HumanTouch = { conversationId: string; createdAt: Date };

export type RateBlock = { total: number; judged: number; withoutTeam: number; rate: number | null };

export type AiQuality = {
  replies: RateBlock & { rewritten: number };
  confirmations: RateBlock;
  reschedules: number;
  cancellations: number;
  escalations: { total: number; rate: number | null; reasons: { label: string; count: number }[] };
  weekly: { weekStart: string; actions: number; rate: number | null }[];
};

const HOUR = 3_600_000;
const MAX_REASONS = 5;
const REVIEW_PREFIX = "Cancelamento para revisão";

/** Motivo de passagem em rótulo fixo — nunca devolve o texto do paciente que vem depois de ":". */
export function escalationReasonLabel(summary: string): string {
  if (summary.startsWith("Resposta da IA barrada")) return "Trava clínica barrou a resposta";
  if (summary.startsWith(REVIEW_PREFIX)) return "Pedido de cancelamento";
  if (summary.startsWith("Lara (")) return "Lara (campanhas)";
  return summary.split(":")[0].trim().slice(0, 60);
}

type Verdict = "without_team" | "with_team" | "pending";

function verdictOf(action: AiQualityAction, touchesByConv: Map<string, number[]>, windowMs: number, now: Date): Verdict {
  const start = action.createdAt.getTime();
  const end = start + windowMs;
  const touched = (touchesByConv.get(action.conversationId) ?? []).some((t) => t > start && t <= end);
  if (touched) return "with_team";
  return now.getTime() >= end ? "without_team" : "pending";
}

function rateBlock(verdicts: Verdict[]): RateBlock {
  const judged = verdicts.filter((v) => v !== "pending").length;
  const withoutTeam = verdicts.filter((v) => v === "without_team").length;
  return { total: verdicts.length, judged, withoutTeam, rate: judged ? withoutTeam / judged : null };
}

/** Segunda-feira (YYYY-MM-DD) da semana do instante, no fuso da clínica (America/Bahia, UTC−3 fixo). */
function weekStartOf(d: Date): string {
  const local = new Date(d.getTime() - 3 * HOUR);
  const dow = (local.getUTCDay() + 6) % 7; // 0 = segunda
  local.setUTCDate(local.getUTCDate() - dow);
  return local.toISOString().slice(0, 10);
}

export function computeAiQuality(
  actions: AiQualityAction[],
  touches: HumanTouch[],
  opts: { now?: Date; windowHours?: number } = {}
): AiQuality {
  const now = opts.now ?? new Date();
  const windowMs = (opts.windowHours ?? 24) * HOUR;
  const touchesByConv = new Map<string, number[]>();
  for (const t of touches) {
    const list = touchesByConv.get(t.conversationId) ?? [];
    list.push(t.createdAt.getTime());
    touchesByConv.set(t.conversationId, list);
  }

  const replies = actions.filter((a) => a.kind === "AI_REPLIED");
  const confirmations = actions.filter((a) => a.kind === "APPT_CONFIRMED");
  const escalations = actions.filter((a) => a.kind === "AI_ESCALATED");
  const attendantEscalations = escalations.filter((a) => !a.summary.startsWith(REVIEW_PREFIX));

  const judgedKinds = new Set(["AI_REPLIED", "APPT_CONFIRMED"]);
  const verdict = new Map<AiQualityAction, Verdict>();
  for (const a of actions) if (judgedKinds.has(a.kind)) verdict.set(a, verdictOf(a, touchesByConv, windowMs, now));

  const reasonCount = new Map<string, number>();
  for (const e of escalations) {
    const label = escalationReasonLabel(e.summary);
    reasonCount.set(label, (reasonCount.get(label) ?? 0) + 1);
  }
  const reasons = [...reasonCount.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, MAX_REASONS);

  const byWeek = new Map<string, AiQualityAction[]>();
  for (const a of actions) {
    const key = weekStartOf(a.createdAt);
    byWeek.set(key, [...(byWeek.get(key) ?? []), a]);
  }
  const weekly = [...byWeek.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([weekStart, list]) => {
      const verdicts = list.flatMap((a) => (verdict.has(a) ? [verdict.get(a)!] : []));
      return { weekStart, actions: list.length, rate: rateBlock(verdicts).rate };
    });

  const replyBase = replies.length + attendantEscalations.length;
  return {
    replies: {
      ...rateBlock(replies.map((a) => verdict.get(a)!)),
      rewritten: replies.filter((a) => a.summary.includes("(reescrita:")).length,
    },
    confirmations: rateBlock(confirmations.map((a) => verdict.get(a)!)),
    reschedules: actions.filter((a) => a.kind === "APPT_RESCHEDULE").length,
    cancellations: actions.filter((a) => a.kind === "APPT_CANCELLED").length,
    escalations: {
      total: escalations.length,
      rate: replyBase ? attendantEscalations.length / replyBase : null,
      reasons,
    },
    weekly,
  };
}
