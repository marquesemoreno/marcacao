import { z } from "zod";

/** Ficha prévia (anamnese) configurável por clínica. O modelo é JSON versionado
 * (FormTemplate); as respostas são validadas aqui antes de gravar criptografadas.
 * Puro — sem banco. */
export const FORM_TEXT_MAX = 2000;

const questionSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9_-]{1,40}$/),
    label: z.string().min(1).max(300),
    type: z.enum(["text", "yesno", "choice"]),
    required: z.boolean(),
    options: z.array(z.string().min(1).max(100)).max(20).optional(),
    /** Pontos de cada opção, na mesma ordem (sim/não: [sim, não]). A soma aparece só para a
     * equipe e o médico na ficha — nunca para o paciente. */
    points: z.array(z.number().int().min(0).max(100)).max(20).optional(),
    /** Só aparece quando outra resposta tem esse valor (ex.: "Quais?" se alergia = sim). */
    showIf: z.object({ id: z.string(), equals: z.string() }).optional(),
  })
  .refine((q) => q.type !== "choice" || (q.options?.length ?? 0) >= 2, "Escolha precisa de 2+ opções");

const templateSchema = z
  .object({ questions: z.array(questionSchema).min(1).max(60) })
  .refine((t) => new Set(t.questions.map((q) => q.id)).size === t.questions.length, "Ids repetidos");

export type FormQuestion = z.infer<typeof questionSchema>;
export type FormTemplateBody = z.infer<typeof templateSchema>;

export function parseFormTemplate(body: unknown): FormTemplateBody {
  return templateSchema.parse(body);
}

const YESNO = ["sim", "nao"];

function valuesOf(q: FormQuestion): string[] {
  return q.type === "yesno" ? YESNO : q.type === "choice" ? q.options ?? [] : [];
}

/** Perguntas que aparecem, em ordem. Sequencial: se a pergunta-mãe está escondida, a filha
 * também fica, mesmo que haja resposta antiga guardada para a mãe. */
export function visibleQuestions(questions: FormQuestion[], answers: Record<string, unknown>): FormQuestion[] {
  const shown = new Set<string>();
  return questions.filter((q) => {
    const ok = !q.showIf || (shown.has(q.showIf.id) && answers[q.showIf.id] === q.showIf.equals);
    if (ok) shown.add(q.id);
    return ok;
  });
}

/** Regras do editor, checadas só ao salvar (fichas antigas continuam legíveis por
 * parseFormTemplate). null = ok; senão, a mensagem para a clínica. */
export function checkTemplateLogic(questions: FormQuestion[]): string | null {
  for (const [i, q] of questions.entries()) {
    if (q.points && q.points.length !== valuesOf(q).length) {
      return `“${q.label}”: os pontos precisam ser um por opção (${valuesOf(q).length}).`;
    }
    if (!q.showIf) continue;
    const parent = questions.slice(0, i).find((p) => p.id === q.showIf!.id);
    if (!parent) return `“${q.label}”: a condição precisa usar uma pergunta anterior.`;
    if (parent.type === "text") return `“${q.label}”: a condição só pode usar pergunta de sim/não ou escolha.`;
    if (!valuesOf(parent).includes(q.showIf.equals)) return `“${q.label}”: a condição usa uma opção que “${parent.label}” não tem.`;
  }
  return null;
}

export type FormScore = { total: number; max: number; answered: number; scored: number };

/** Soma dos pontos das opções escolhidas. null quando a ficha não tem pergunta pontuada. */
export function scoreFormAnswers(questions: FormQuestion[], answers: Record<string, string>): FormScore | null {
  const scored = questions.filter((q) => q.points?.length);
  if (!scored.length) return null;
  let total = 0;
  let max = 0;
  let answered = 0;
  for (const q of scored) {
    max += Math.max(...q.points!);
    const idx = valuesOf(q).indexOf(answers[q.id]);
    if (idx >= 0) {
      total += q.points![idx] ?? 0;
      answered++;
    }
  }
  return { total, max, answered, scored: scored.length };
}

export type FormValidation =
  | { ok: true; answers: Record<string, string> }
  | { ok: false; errors: Record<string, string> };

export function validateFormAnswers(questions: FormQuestion[], input: Record<string, unknown>): FormValidation {
  const answers: Record<string, string> = {};
  const errors: Record<string, string> = {};
  const shown = new Set<string>();
  for (const q of questions) {
    if (q.showIf && (!shown.has(q.showIf.id) || answers[q.showIf.id] !== q.showIf.equals)) continue;
    shown.add(q.id);
    const raw = input[q.id];
    const value = typeof raw === "string" ? raw.trim().slice(0, FORM_TEXT_MAX) : "";
    if (!value) {
      if (q.required) errors[q.id] = "Obrigatório";
      continue;
    }
    if (q.type === "yesno" && !YESNO.includes(value)) errors[q.id] = "Resposta inválida";
    else if (q.type === "choice" && !q.options!.includes(value)) errors[q.id] = "Resposta inválida";
    else answers[q.id] = value;
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, answers };
}
