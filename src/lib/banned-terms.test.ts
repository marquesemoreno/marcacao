import { describe, expect, it, vi } from "vitest";
import { BANNED_TERMS_MAX, enforceBannedTerms, findBannedTerms, parseBannedTerms } from "./banned-terms";

describe("parseBannedTerms", () => {
  it("separa por linha, vírgula ou ponto e vírgula, tira vazios e repetidos", () => {
    expect(parseBannedTerms("barato\npromoção, Barato;  Clínica X  \n\n")).toEqual(["barato", "promoção", "Clínica X"]);
  });

  it("descarta termo longo demais e limita a quantidade", () => {
    expect(parseBannedTerms("a".repeat(41))).toEqual([]);
    const many = Array.from({ length: BANNED_TERMS_MAX + 5 }, (_, i) => `termo${i}`).join("\n");
    expect(parseBannedTerms(many)).toHaveLength(BANNED_TERMS_MAX);
  });
});

describe("findBannedTerms", () => {
  it("acha palavra inteira sem ligar para maiúscula ou acento", () => {
    expect(findBannedTerms("Consulta BARATA e Promocao hoje", ["barata", "promoção"])).toEqual(["barata", "promoção"]);
  });

  it("não acha pedaço de outra palavra", () => {
    expect(findBannedTerms("Atendimento baratíssimo", ["barato"])).toEqual([]);
    expect(findBannedTerms("Vamos cobrar", ["cobra"])).toEqual([]);
  });

  it("acha termo de mais de uma palavra", () => {
    expect(findBannedTerms("Melhor que a Clínica  Xis da esquina", ["clinica xis"])).toEqual(["clinica xis"]);
  });

  it("sem termos, não acha nada", () => {
    expect(findBannedTerms("qualquer texto", [])).toEqual([]);
  });
});

describe("enforceBannedTerms", () => {
  const ok = { text: "Temos horário amanhã.", firstBlock: null, finalBlock: null } as const;

  it("sem termos ou sem texto, devolve a resposta como veio e não reescreve", async () => {
    const rewrite = vi.fn();
    expect(await enforceBannedTerms(ok, [], rewrite, () => false)).toEqual({ ...ok, bannedRewritten: false, bannedBlock: false });
    const none = { text: null, firstBlock: null, finalBlock: null };
    expect(await enforceBannedTerms(none, ["barato"], rewrite, () => false)).toEqual({ ...none, bannedRewritten: false, bannedBlock: false });
    expect(rewrite).not.toHaveBeenCalled();
  });

  it("com termo, reescreve uma vez dizendo quais palavras evitar", async () => {
    const rewrite = vi.fn().mockResolvedValue("Temos um valor acessível.");
    const r = await enforceBannedTerms({ ...ok, text: "Temos um valor barato." }, ["barato"], rewrite, () => false);
    expect(rewrite).toHaveBeenCalledOnce();
    expect(rewrite.mock.calls[0][0]).toContain("barato");
    expect(r).toMatchObject({ text: "Temos um valor acessível.", bannedRewritten: true, bannedBlock: false });
  });

  it("se a reescrita ainda tem o termo, falha ou cai na trava clínica, não envia", async () => {
    const still = await enforceBannedTerms({ ...ok, text: "barato" }, ["barato"], async () => "bem barato", () => false);
    expect(still).toMatchObject({ text: null, bannedBlock: true });
    const failed = await enforceBannedTerms({ ...ok, text: "barato" }, ["barato"], async () => null, () => false);
    expect(failed).toMatchObject({ text: null, bannedBlock: true });
    const clinical = await enforceBannedTerms({ ...ok, text: "barato" }, ["barato"], async () => "você tem cistite", () => true);
    expect(clinical).toMatchObject({ text: null, bannedBlock: true });
  });
});
