import { describe, expect, it } from "vitest";
import { arquivoPasta, mesAnterior, mesValido, mexeNaPasta } from "./pasta-mes";

/** Pasta do mês (3c): as provas do fechamento guardadas por competência. */

const f = (name: string, type = "", size = 1000) => ({ name, type, size });

describe("arquivoPasta", () => {
  it.each([
    ["extrato.pdf", "application/pdf"],
    ["guia.PDF", ""],
    ["foto.jpg", "image/jpeg"],
    ["print.png", "image/png"],
    ["itau.ofx", ""],
    ["nota.xml", "text/xml"],
    ["folha.csv", "text/csv"],
    ["convenio.xlsx", ""],
    ["antigo.xls", ""],
    ["calc.ods", ""],
  ])("aceita %s", (nome, tipo) => {
    expect(arquivoPasta(f(nome, tipo)).ok).toBe(true);
  });

  it("recusa tipo fora da lista, vazio e maior que 15 MB", () => {
    expect(arquivoPasta(f("virus.exe", "application/x-msdownload"))).toEqual({ ok: false, erro: "Envie PDF, imagem, OFX, XML, CSV ou planilha." });
    expect(arquivoPasta(f("doc.docx"))).toMatchObject({ ok: false });
    expect(arquivoPasta(f("x.pdf", "application/pdf", 0))).toEqual({ ok: false, erro: "Arquivo vazio." });
    expect(arquivoPasta(f("x.pdf", "application/pdf", 15 * 1024 * 1024))).toMatchObject({ ok: true });
    expect(arquivoPasta(f("x.pdf", "application/pdf", 15 * 1024 * 1024 + 1))).toEqual({ ok: false, erro: "Arquivo maior que 15 MB." });
  });

  it("devolve a extensão para o nome guardado", () => {
    expect(arquivoPasta(f("Extrato Itaú.OFX"))).toEqual({ ok: true, ext: "ofx" });
    expect(arquivoPasta(f("foto", "image/jpeg"))).toEqual({ ok: true, ext: "jpg" });
    expect(arquivoPasta(f("Foto.JPEG"))).toEqual({ ok: true, ext: "jpg" });
  });
});

describe("mesValido", () => {
  it("aceita AAAA-MM com mês de 01 a 12", () => {
    expect(mesValido("2026-11")).toBe(true);
    expect(mesValido("2026-01")).toBe(true);
    expect(mesValido("2026-12")).toBe(true);
  });
  it.each(["2026-13", "2026-00", "2026-1", "26-11", "2026-11-01", "", "abc", "1999-12"])("recusa %j", (m) => {
    expect(mesValido(m)).toBe(false);
  });
});

describe("mesAnterior", () => {
  it("abre no mês que se fecha: o anterior, virando o ano em janeiro", () => {
    expect(mesAnterior("2026-12-07")).toBe("2026-11");
    expect(mesAnterior("2027-01-03")).toBe("2026-12");
    expect(mesAnterior("2026-10-31")).toBe("2026-09");
  });
});

describe("mexeNaPasta", () => {
  it("envia e apaga: o escritório; a gestão só quando não há escritório; leitura nunca", () => {
    expect(mexeNaPasta("SOCIO", false)).toBe(true);
    expect(mexeNaPasta("ANALISTA", false)).toBe(true);
    expect(mexeNaPasta("GESTOR", false)).toBe(false);
    expect(mexeNaPasta("GESTOR", true)).toBe(true);
    expect(mexeNaPasta("CONTADOR_LEITURA", true)).toBe(false);
    expect(mexeNaPasta("PROFISSIONAL", true)).toBe(false);
  });
});
