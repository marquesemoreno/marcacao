import { describe, expect, it } from "vitest";
import { inventedNumbers } from "./ai-number-guard";

const facts = [
  "Conversão caiu de 32,5% para 28% (−5 pts).",
  "Conversas subiram 12% (140 → 157).",
  "Oportunidade: 23 pacientes sem agendamento, cerca de R$ 4.600.",
];

describe("inventedNumbers", () => {
  it("texto que só usa números dos fatos passa", () => {
    expect(inventedNumbers("A conversão foi de 32,5% para 28%, com 157 conversas e R$ 4.600 parados em 23 pacientes.", facts)).toEqual([]);
  });

  it("aponta o número que não está nos fatos", () => {
    expect(inventedNumbers("A conversão caiu 30% e 40 pacientes sumiram.", facts)).toEqual(["30", "40"]);
  });

  it("entende milhar e decimal do jeito brasileiro", () => {
    expect(inventedNumbers("R$ 4600, 32.5% e cerca de 4.600 reais", facts)).toEqual([]);
    expect(inventedNumbers("R$ 4.700 e 28,5%", facts)).toEqual(["4700", "28.5"]);
  });

  it("ignora a numeração de lista no começo da linha", () => {
    expect(inventedNumbers("1) Conversão caiu para 28%.\n2. Responder mais rápido.", facts)).toEqual([]);
  });

  it("aceita números do texto de apoio (ex.: o período)", () => {
    expect(inventedNumbers("Nos últimos 30 dias, 157 conversas.", facts, ["Últimos 30 dias"])).toEqual([]);
  });
});
