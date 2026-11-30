import { describe, it, expect } from "vitest";
import {
  SCRIBE_CHUNK_MAX_BYTES,
  SCRIBE_MAX_CHUNKS,
  SCRIBE_SECTIONS,
  buildScribeMessages,
  checkScribeChunk,
  formatScribeDraft,
  parseScribeDraft,
  scribeTranscriptProblem,
  sniffAudio,
} from "./consult-scribe";

const bytes = (...head: number[]) => new Uint8Array([...head, ...new Array(2000).fill(0)]);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

describe("sniffAudio — confere o arquivo pelos bytes, não pela extensão", () => {
  it("reconhece webm, ogg, mp4/m4a, mp3 e wav", () => {
    expect(sniffAudio(bytes(0x1a, 0x45, 0xdf, 0xa3))).toBe("webm");
    expect(sniffAudio(bytes(...ascii("OggS")))).toBe("ogg");
    expect(sniffAudio(bytes(0, 0, 0, 0x20, ...ascii("ftypM4A ")))).toBe("mp4");
    expect(sniffAudio(bytes(...ascii("ID3")))).toBe("mp3");
    expect(sniffAudio(bytes(0xff, 0xfb))).toBe("mp3");
    expect(sniffAudio(bytes(...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WAVE")))).toBe("wav");
  });

  it("recusa o que não é áudio (ex.: PDF, HTML)", () => {
    expect(sniffAudio(bytes(...ascii("%PDF-1.7")))).toBeNull();
    expect(sniffAudio(bytes(...ascii("<html>")))).toBeNull();
  });
});

describe("checkScribeChunk", () => {
  const webm = bytes(0x1a, 0x45, 0xdf, 0xa3);

  it("aceita um pedaço válido e devolve a extensão para a transcrição", () => {
    expect(checkScribeChunk({ bytes: webm, index: 0 })).toEqual({ ok: true, extension: "webm" });
  });

  it("recusa pedaço grande demais, vazio, fora de ordem ou além do limite de pedaços", () => {
    expect(checkScribeChunk({ bytes: new Uint8Array(SCRIBE_CHUNK_MAX_BYTES + 1).fill(0x1a), index: 0 }).ok).toBe(false);
    expect(checkScribeChunk({ bytes: new Uint8Array(10), index: 0 }).ok).toBe(false);
    expect(checkScribeChunk({ bytes: webm, index: -1 }).ok).toBe(false);
    expect(checkScribeChunk({ bytes: webm, index: SCRIBE_MAX_CHUNKS }).ok).toBe(false);
  });

  it("recusa arquivo que não é áudio", () => {
    const r = checkScribeChunk({ bytes: bytes(...ascii("%PDF")), index: 0 });
    expect(r).toEqual({ ok: false, error: "O arquivo enviado não é um áudio." });
  });
});

describe("scribeTranscriptProblem", () => {
  it("transcrição curta demais não vira rascunho", () => {
    expect(scribeTranscriptProblem("bom dia")).toMatch(/curta/);
    expect(scribeTranscriptProblem("   ")).toMatch(/curta/);
  });
  it("transcrição normal passa", () => {
    expect(scribeTranscriptProblem("paciente relata dor lombar há duas semanas, piora ao sentar, sem febre, sem perda de peso, já tomou dipirona")).toBeNull();
  });
  it("transcrição longa demais é recusada", () => {
    expect(scribeTranscriptProblem("palavra ".repeat(20000))).toMatch(/longa/);
  });
});

describe("buildScribeMessages", () => {
  it("instrui a não inventar e a deixar vazio o que não foi dito; transcrição vai como dado do usuário", () => {
    const msgs = buildScribeMessages("paciente relata dor", { specialty: "Urologia" });
    expect(msgs[0].role).toBe("system");
    expect(msgs[0].content).toMatch(/não invente/i);
    expect(msgs[0].content).toMatch(/""/);
    expect(msgs[0].content).toContain("Urologia");
    for (const s of SCRIBE_SECTIONS) expect(msgs[0].content).toContain(s.key);
    expect(msgs[1]).toEqual({ role: "user", content: expect.stringContaining("paciente relata dor") });
  });
});

describe("parseScribeDraft", () => {
  it("lê o JSON do modelo, apara e trata campo ausente como vazio", () => {
    const d = parseScribeDraft(JSON.stringify({ queixaPrincipal: "  Dor lombar ", conduta: "Pedir ressonância" }));
    expect(d.queixaPrincipal).toBe("Dor lombar");
    expect(d.conduta).toBe("Pedir ressonância");
    expect(d.historia).toBe("");
  });

  it("'não mencionado' e variações viram vazio", () => {
    const d = parseScribeDraft(JSON.stringify({ exameFisico: "Não mencionado.", avaliacao: "N/A" }));
    expect(d.exameFisico).toBe("");
    expect(d.avaliacao).toBe("");
  });

  it("ignora campos desconhecidos e tipos errados; JSON inválido lança erro", () => {
    const d = parseScribeDraft(JSON.stringify({ queixaPrincipal: 42, extra: "x" }));
    expect(d.queixaPrincipal).toBe("");
    expect(d).not.toHaveProperty("extra");
    expect(() => parseScribeDraft("não é json")).toThrow();
  });
});

describe("formatScribeDraft", () => {
  it("texto para colar no prontuário: só as seções preenchidas, com título", () => {
    const text = formatScribeDraft(parseScribeDraft(JSON.stringify({ queixaPrincipal: "Dor lombar", conduta: "Ressonância" })));
    expect(text).toBe("Queixa principal:\nDor lombar\n\nConduta e plano:\nRessonância");
  });
  it("rascunho vazio vira string vazia", () => {
    expect(formatScribeDraft(parseScribeDraft("{}"))).toBe("");
  });
});
