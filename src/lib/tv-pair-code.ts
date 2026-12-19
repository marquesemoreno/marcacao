/** Regras do código de pareamento usadas na TV, na tela de Configurações e no servidor. Puro. */
export const TV_PAIR_MINUTES = 10;

/** Endereço da clínica em /tv/<clinica>, a partir do nome fantasia. */
export function clinicSlug(name: string): string {
  return name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** "482 913" → "482913"; null se não tiver 6 números. */
export function parsePairCode(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  return digits.length === 6 ? digits : null;
}
