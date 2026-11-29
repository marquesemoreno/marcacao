/** Mês fechado é imutável (docs/PLANO_MODULO_FINANCEIRO.md §4.1, regra 5).
 * Esta é a checagem da action; o banco repete a mesma regra por trigger quando
 * as tabelas de títulos e movimentos existirem. Datas sempre "AAAA-MM-DD". */

const DATE = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export class PeriodClosedError extends Error {
  constructor(public readonly competencia: string) {
    const [ano, mes] = competencia.split("-");
    super(`A competência ${mes}/${ano} está fechada. Lance o ajuste no mês aberto, com referência ao original.`);
    this.name = "PeriodClosedError";
  }
}

/** "2026-11-30" → "2026-11". */
export function competenciaOf(data: string): string {
  const match = DATE.exec(data);
  if (!match) throw new Error(`Data inválida (use AAAA-MM-DD): "${data}"`);
  return `${match[1]}-${match[2]}`;
}

/** Lança PeriodClosedError se a data cair numa competência fechada. */
export function assertPeriodOpen(data: string, competenciasFechadas: ReadonlySet<string>): void {
  const competencia = competenciaOf(data);
  if (competenciasFechadas.has(competencia)) throw new PeriodClosedError(competencia);
}
