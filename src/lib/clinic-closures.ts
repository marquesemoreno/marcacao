/** Dias fechados da clínica (ClinicClosure): validação do que a gestão cadastra. Puro. */

export const CLOSURE_LABEL_MAX = 60;
const MAX_DAYS_AHEAD = 730;

export type ClosureInput = { ok: true; date: string; label: string | null } | { ok: false; error: string };

/** `today` = AAAA-MM-DD no fuso da clínica (todayInBahia). Aceita de hoje até 2 anos à frente. */
export function parseClosureInput(input: { date: unknown; label: unknown }, today: string): ClosureInput {
  const date = String(input.date ?? "").trim();
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(`${date}T00:00:00Z`) : NaN;
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== date) return { ok: false, error: "Data inválida." };
  const days = (ms - Date.parse(`${today}T00:00:00Z`)) / 86_400_000;
  if (days < 0) return { ok: false, error: "Escolha hoje ou um dia à frente." };
  if (days > MAX_DAYS_AHEAD) return { ok: false, error: "Cadastre no máximo 2 anos à frente." };
  const label = String(input.label ?? "").trim();
  if (label.length > CLOSURE_LABEL_MAX) return { ok: false, error: `Motivo com no máximo ${CLOSURE_LABEL_MAX} caracteres.` };
  return { ok: true, date, label: label || null };
}
