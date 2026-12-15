import { createHmac } from "crypto";

/** Endereço do QR da recepção derivado do id + segredo do servidor: dá pra reimprimir o cartaz
 * sem guardar o link no banco (lá fica só o hash, como nos outros links). Puro — sem banco. */
export function qrTokenFor(displayId: string, secret: string): string {
  if (!secret) throw new Error("Segredo do servidor ausente.");
  return createHmac("sha256", secret).update(`tv-qr:${displayId}`).digest("base64url");
}
