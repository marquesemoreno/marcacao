/** Curva ABC dos gastos (Fatia 4b, docs/plano-fatia4-relatorios.md): onde está o grosso da
 * despesa. A = contas que somam os primeiros 80%, B até 95%, C o resto. Puro. */
import type { DreSection } from "./dre";

export type ItemAbc = { chave: string; nome: string; centavos: number };
export type Classe = "A" | "B" | "C";
export type LinhaAbc = ItemAbc & { pct: number; acumulado: number; classe: Classe };

const round1 = (n: number) => Math.round(n * 10) / 10;

export function curvaAbc(entrada: ItemAbc[]) {
  const porChave = new Map<string, ItemAbc>();
  for (const i of entrada) {
    const j = porChave.get(i.chave) ?? { chave: i.chave, nome: i.nome, centavos: 0 };
    j.centavos += i.centavos;
    porChave.set(i.chave, j);
  }
  const itens = [...porChave.values()].filter((i) => i.centavos > 0).sort((a, b) => b.centavos - a.centavos || a.nome.localeCompare(b.nome));
  const totalCentavos = itens.reduce((s, i) => s + i.centavos, 0);
  const classes: Record<Classe, { itens: number; centavos: number }> = { A: { itens: 0, centavos: 0 }, B: { itens: 0, centavos: 0 }, C: { itens: 0, centavos: 0 } };
  let antes = 0;
  const linhas: LinhaAbc[] = itens.map((i) => {
    // A classe vem de onde a conta COMEÇA: a que cruza 80% ainda é das grandes.
    const inicio = (antes / totalCentavos) * 100;
    antes += i.centavos;
    const classe: Classe = inicio < 80 ? "A" : inicio < 95 ? "B" : "C";
    classes[classe].itens++;
    classes[classe].centavos += i.centavos;
    return { ...i, pct: round1((i.centavos / totalCentavos) * 100), acumulado: round1((antes / totalCentavos) * 100), classe };
  });
  return { totalCentavos, itens: linhas, classes };
}

/** Contas de gasto da DRE: seções 2 a 6 com valor negativo (receita financeira fica de fora). */
export function gastosDaDre(secoes: DreSection[]): ItemAbc[] {
  return secoes
    .filter((s) => s.codigo !== "1")
    .flatMap((s) => s.linhas)
    .filter((l) => l.centavos < 0)
    .map((l) => ({ chave: l.codigo, nome: `${l.codigo} ${l.nome}`, centavos: -l.centavos }));
}
