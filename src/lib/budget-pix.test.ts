import { describe, expect, it } from "vitest";
import { parsePixValue, withPix } from "./budget-pix";

describe("parsePixValue", () => {
  it.each([["1.500,50", 150050], ["R$ 1500", 150000], ["1500.5", 150050], ["1.500", 150000], ["0,01", 1], ["100.000,00", 10_000_000]])("%s", (raw, cents) => {
    expect(parsePixValue(raw)).toBe(cents);
  });
  it.each(["", "0", "-10", "abc", "1,234", "15.00,00", "100.000,01"])("recusa %s", (raw) => {
    expect(parsePixValue(raw)).toBeNull();
  });
});

describe("withPix", () => {
  it("põe o código no fim, com o valor", () => {
    expect(withPix("Oi, Ana!\n", 150050, "000201ABC")).toBe("Oi, Ana!\n\nPix copia e cola de R$ 1.500,50:\n000201ABC");
  });
  it("troca o Pix anterior e guarda o que foi escrito depois dele", () => {
    const first = withPix("Oi!", 100, "000201A B") + "\n\nQualquer dúvida, me chama.";
    expect(withPix(first, 200, "000201C")).toBe("Oi!\n\nQualquer dúvida, me chama.\n\nPix copia e cola de R$ 2,00:\n000201C");
  });
});
