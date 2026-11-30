import { describe, expect, it } from "vitest";
import { checkTemplateLogic, parseFormTemplate, scoreFormAnswers, validateFormAnswers, visibleQuestions, type FormQuestion } from "./patient-form";

const questions: FormQuestion[] = [
  { id: "queixa", label: "Qual o motivo da consulta?", type: "text", required: true },
  { id: "alergia", label: "Tem alergia a algum medicamento?", type: "yesno", required: true },
  { id: "quais", label: "Quais?", type: "text", required: false, showIf: { id: "alergia", equals: "sim" } },
  { id: "dor", label: "Nível de dor", type: "choice", options: ["nenhuma", "leve", "forte"], required: false },
];

describe("parseFormTemplate", () => {
  it("aceita modelo válido", () => {
    expect(parseFormTemplate({ questions }).questions).toHaveLength(4);
  });
  it("recusa ids repetidos e escolha sem opções", () => {
    expect(() => parseFormTemplate({ questions: [questions[0], questions[0]] })).toThrow();
    expect(() => parseFormTemplate({ questions: [{ id: "x", label: "X", type: "choice", required: true }] })).toThrow();
  });
});

describe("validateFormAnswers", () => {
  it("ok com obrigatórias preenchidas; descarta chaves desconhecidas e apara texto", () => {
    const r = validateFormAnswers(questions, { queixa: "  dor nas costas ", alergia: "nao", intruso: "x" });
    expect(r).toEqual({ ok: true, answers: { queixa: "dor nas costas", alergia: "nao" } });
  });
  it("aponta obrigatória vazia", () => {
    const r = validateFormAnswers(questions, { queixa: " ", alergia: "sim" });
    expect(r).toEqual({ ok: false, errors: { queixa: "Obrigatório" } });
  });
  it("valor fora das opções é erro", () => {
    const r = validateFormAnswers(questions, { queixa: "a", alergia: "talvez", dor: "média" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(["alergia", "dor"]);
  });
  it("pergunta condicional escondida é ignorada", () => {
    const r = validateFormAnswers(questions, { queixa: "a", alergia: "nao", quais: "dipirona" });
    expect(r).toEqual({ ok: true, answers: { queixa: "a", alergia: "nao" } });
  });
  it("texto longo é cortado no limite", () => {
    const r = validateFormAnswers(questions, { queixa: "x".repeat(5000), alergia: "nao" });
    expect(r.ok && r.answers.queixa.length).toBe(2000);
  });
});

describe("visibleQuestions", () => {
  const chain: FormQuestion[] = [
    { id: "fuma", label: "Fuma?", type: "yesno", required: true },
    { id: "parou", label: "Já tentou parar?", type: "yesno", required: false, showIf: { id: "fuma", equals: "sim" } },
    { id: "como", label: "Como tentou?", type: "text", required: false, showIf: { id: "parou", equals: "sim" } },
  ];

  it("mostra a condicional quando a resposta bate", () => {
    expect(visibleQuestions(chain, { fuma: "sim", parou: "sim" }).map((q) => q.id)).toEqual(["fuma", "parou", "como"]);
  });

  it("em cadeia: pergunta-mãe escondida esconde a filha, mesmo com resposta antiga guardada", () => {
    expect(visibleQuestions(chain, { fuma: "nao", parou: "sim" }).map((q) => q.id)).toEqual(["fuma"]);
  });

  it("validateFormAnswers segue a mesma regra (não grava resposta de pergunta escondida)", () => {
    const r = validateFormAnswers(chain, { fuma: "nao", parou: "sim", como: "adesivo" });
    expect(r).toEqual({ ok: true, answers: { fuma: "nao" } });
  });
});

describe("checkTemplateLogic (ao salvar)", () => {
  const base: FormQuestion[] = [
    { id: "alergia", label: "Alergia?", type: "yesno", required: true },
    { id: "dor", label: "Dor", type: "choice", options: ["leve", "forte"], required: false },
  ];

  it("aceita condição em pergunta anterior de sim/não ou escolha, com valor existente", () => {
    expect(checkTemplateLogic([...base, { id: "q", label: "Quais?", type: "text", required: false, showIf: { id: "alergia", equals: "sim" } }])).toBeNull();
    expect(checkTemplateLogic([...base, { id: "q", label: "Onde?", type: "text", required: false, showIf: { id: "dor", equals: "forte" } }])).toBeNull();
  });

  it("recusa condição que aponta para pergunta posterior, de texto, inexistente ou valor fora das opções", () => {
    const later: FormQuestion[] = [{ id: "q", label: "Quais?", type: "text", required: false, showIf: { id: "alergia", equals: "sim" } }, ...base];
    expect(checkTemplateLogic(later)).toMatch(/anterior/);
    expect(checkTemplateLogic([{ id: "t", label: "T", type: "text", required: true }, { id: "q", label: "Q", type: "text", required: false, showIf: { id: "t", equals: "x" } }])).toMatch(/sim\/não ou escolha/);
    expect(checkTemplateLogic([...base, { id: "q", label: "Q", type: "text", required: false, showIf: { id: "nada", equals: "sim" } }])).toMatch(/anterior/);
    expect(checkTemplateLogic([...base, { id: "q", label: "Q", type: "text", required: false, showIf: { id: "dor", equals: "média" } }])).toMatch(/opção/);
  });

  it("recusa pontos em número diferente das opções", () => {
    expect(checkTemplateLogic([{ id: "d", label: "D", type: "choice", options: ["a", "b"], points: [1], required: true }])).toMatch(/pontos/);
    expect(checkTemplateLogic([{ id: "s", label: "S", type: "yesno", points: [1, 0, 2], required: true }])).toMatch(/pontos/);
    expect(checkTemplateLogic([{ id: "s", label: "S", type: "yesno", points: [1, 0], required: true }])).toBeNull();
  });
});

describe("scoreFormAnswers", () => {
  const scored: FormQuestion[] = [
    { id: "freq", label: "Frequência", type: "choice", options: ["nunca", "às vezes", "sempre"], points: [0, 2, 5], required: true },
    { id: "noite", label: "Acorda à noite?", type: "yesno", points: [3, 0], required: true },
    { id: "obs", label: "Observações", type: "text", required: false },
  ];

  it("soma os pontos das opções escolhidas e informa o máximo possível", () => {
    expect(scoreFormAnswers(scored, { freq: "às vezes", noite: "sim", obs: "x" })).toEqual({ total: 5, max: 8, answered: 2, scored: 2 });
  });

  it("pergunta pontuada sem resposta não soma, e aparece em answered", () => {
    expect(scoreFormAnswers(scored, { noite: "nao" })).toEqual({ total: 0, max: 8, answered: 1, scored: 2 });
  });

  it("ficha sem nenhuma pergunta pontuada não tem pontuação", () => {
    expect(scoreFormAnswers(questions, { queixa: "a", alergia: "sim" })).toBeNull();
  });
});
