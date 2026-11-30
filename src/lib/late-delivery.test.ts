import { describe, expect, it } from "vitest";
import { LATE_DELIVERY_HOURS, lateDeliveryHours, lateDeliveryNote } from "./late-delivery";

const NOW = new Date("2026-11-30T15:00:00Z");
const secondsAgo = (s: number) => Math.floor(NOW.getTime() / 1000) - s;

describe("lateDeliveryHours", () => {
  it("mensagem que chegou na hora não é atrasada", () => {
    expect(lateDeliveryHours(secondsAgo(5), NOW)).toBeNull();
    expect(lateDeliveryHours(secondsAgo(11 * 3600), NOW)).toBeNull();
  });

  it(`a partir de ${LATE_DELIVERY_HOURS} h de atraso devolve as horas (arredondadas para baixo)`, () => {
    expect(lateDeliveryHours(secondsAgo(12 * 3600), NOW)).toBe(12);
    expect(lateDeliveryHours(secondsAgo(30 * 3600 + 1800), NOW)).toBe(30);
  });

  it("aceita o carimbo como texto ou como objeto { low } (formatos da Evolution)", () => {
    expect(lateDeliveryHours(String(secondsAgo(20 * 3600)), NOW)).toBe(20);
    expect(lateDeliveryHours({ low: secondsAgo(20 * 3600), high: 0 }, NOW)).toBe(20);
  });

  it("aceita carimbo em milissegundos", () => {
    expect(lateDeliveryHours((NOW.getTime() - 15 * 3_600_000), NOW)).toBe(15);
  });

  it("sem carimbo, carimbo inválido ou no futuro: trata como chegada normal", () => {
    expect(lateDeliveryHours(undefined, NOW)).toBeNull();
    expect(lateDeliveryHours(null, NOW)).toBeNull();
    expect(lateDeliveryHours("abc", NOW)).toBeNull();
    expect(lateDeliveryHours(0, NOW)).toBeNull();
    expect(lateDeliveryHours(secondsAgo(-3600), NOW)).toBeNull();
  });
});

describe("lateDeliveryNote", () => {
  it("explica para a equipe, em horas ou dias, que nada automático foi enviado", () => {
    expect(lateDeliveryNote(14)).toMatch(/14 horas/);
    expect(lateDeliveryNote(50)).toMatch(/2 dias/);
    expect(lateDeliveryNote(14)).toMatch(/nenhuma resposta automática/i);
  });
});
