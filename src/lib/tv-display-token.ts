import { createHmac } from "crypto";

/** Endereço do link de TV, totem ou QR derivado do id + segredo do servidor: dá pra copiar o link
 * de novo quando quiser, sem guardá-lo no banco (lá fica só o hash). Desligar continua valendo
 * (revokedAt). O prefixo "tv-qr:" ficou do primeiro uso (QR, 15/12): mudar quebraria os cartazes
 * já impressos. Puro — sem banco. */
export function displayTokenFor(displayId: string, secret: string): string {
  if (!secret) throw new Error("Segredo do servidor ausente.");
  return createHmac("sha256", secret).update(`tv-qr:${displayId}`).digest("base64url");
}
