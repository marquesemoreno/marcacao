/** Indicadores do mês (Fatia 4d), lidos da DRE já montada. Valores com sinal (receita +, gasto −);
 * porcentagens em pontos-base (1% = 100), nulas quando não há receita. */

type Secao = { codigo: string; centavos: number; linhas: { codigo: string; centavos: number }[] };

export type Indicadores = {
  /** Resultado líquido + pró-labore (4.1.06): o que o sócio tirou do negócio. */
  lucroDonoCentavos: number;
  /** Repasse médico (3.1) + pessoal (4.1) sobre a receita. */
  custoGenteBp: number | null;
  /** Custos diretos (seção 3) sobre a receita. */
  custoDiretoBp: number | null;
  margemEbitdaBp: number | null;
};

const dentro = (codigo: string, conta: string) => codigo === conta || codigo.startsWith(`${conta}.`);

export function indicadoresDoMes(secoes: Secao[]): Indicadores {
  const linhas = secoes.flatMap((s) => s.linhas);
  const soma = (conta: string) => linhas.reduce((t, l) => t + (dentro(l.codigo, conta) ? l.centavos : 0), 0);
  const sec = (c: string) => secoes.find((s) => s.codigo === c)?.centavos ?? 0;
  const receita = sec("1");
  const bp = (gasto: number) => (receita > 0 ? Math.round((gasto / receita) * 10_000) : null);
  const ebitda = receita + sec("2") + sec("3") + sec("4");
  const resultado = ebitda + sec("5") + sec("6");
  return {
    lucroDonoCentavos: resultado - soma("4.1.06"),
    custoGenteBp: bp(-(soma("3.1") + soma("4.1"))),
    custoDiretoBp: bp(-sec("3")),
    margemEbitdaBp: bp(ebitda),
  };
}
