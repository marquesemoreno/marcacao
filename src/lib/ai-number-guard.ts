/**
 * Trava contra número inventado: todo número do texto da IA tem de estar nos fatos que ela
 * recebeu. A ideia vem do Central (conferirNumeros, MIT, © 2026 Matheus Mongarde — ver NOTICE);
 * aqui com o formato brasileiro (1.234,5) e ignorando a numeração de lista.
 */

/** "4.600" → "4600", "32,5" → "32.5", "32.5" → "32.5": a mesma grafia para comparar. */
function normalize(token: string): string {
  let t = token;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  return String(Number(t));
}

function numbersIn(text: string): string[] {
  const withoutListMarkers = text.replace(/^\s*\d+[.)]\s/gm, "");
  return (withoutListMarkers.match(/\d+(?:[.,]\d+)*/g) ?? []).map(normalize);
}

/** Números do texto que não aparecem nos fatos nem no texto de apoio (ex.: nome do período). */
export function inventedNumbers(text: string, facts: string[], context: string[] = []): string[] {
  const allowed = new Set([...facts, ...context].flatMap(numbersIn));
  return [...new Set(numbersIn(text).filter((n) => !allowed.has(n)))];
}
