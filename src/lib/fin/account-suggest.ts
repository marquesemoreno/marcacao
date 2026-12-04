/** Sugestão de conta do plano pelo nome (conta do ERP, descrição ou fornecedor). É só sugestão:
 * quem lança confirma. Na dúvida, não sugere. Ordem: palavras que a empresa acrescentou no plano,
 * as regras fixas abaixo, as palavras que vieram do modelo. */
import { DEFAULT_CHART, normalizarTexto, type ChartAccount } from "./chart-of-accounts";

type Rule = { tipo: "R" | "P" | "*"; re: RegExp; codigo: string };

// A ordem importa: a primeira regra que casa vence (ex.: honorários médicos antes de honorários).
const RULES: Rule[] = [
  { tipo: "*", re: /transfer/, codigo: "8" },

  { tipo: "R", re: /particular/, codigo: "1.1" },
  { tipo: "R", re: /conven|\bsus\b|planserv|unimed|bradesco|amil|sulamer|cassi|hapvida|plano de saude/, codigo: "1.2" },
  { tipo: "R", re: /exame|imagem|laborat/, codigo: "1.3" },
  { tipo: "R", re: /cirurg|procediment|internac/, codigo: "1.4" },
  { tipo: "R", re: /rendiment|aplicac/, codigo: "5.5" },
  { tipo: "R", re: /aporte/, codigo: "7.4" },
  { tipo: "R", re: /emprest|financiam/, codigo: "7.2" },

  { tipo: "P", re: /honorar\w* (medic|profission)|repasse/, codigo: "3.1" },
  { tipo: "P", re: /limpeza|higieniz/, codigo: "4.2.07" }, // antes de "material": material de limpeza é ocupação
  { tipo: "P", re: /material de escritorio|papelaria/, codigo: "4.3.05" },
  { tipo: "P", re: /gases? medicin|oxigen/, codigo: "3.2.04" },
  { tipo: "P", re: /opme|protese|ortese/, codigo: "3.2.03" },
  { tipo: "P", re: /material\w* .*medicament|medicament\w* .*material/, codigo: "3.2.05" },
  { tipo: "P", re: /medicament/, codigo: "3.2.02" },
  { tipo: "P", re: /material|insumo|descartav/, codigo: "3.2.01" },
  { tipo: "P", re: /taxa\w* (de )?cart|cartao|\bmdr\b|adquirent/, codigo: "3.3" },
  { tipo: "P", re: /laborat|terceiriz/, codigo: "3.4" },
  { tipo: "P", re: /glosa/, codigo: "2.2" },
  { tipo: "P", re: /irpj|csll|imposto de renda/, codigo: "6" },
  { tipo: "P", re: /\biss\b|\bpis\b|cofins|\bdas\b|simples nacional/, codigo: "2.1" },
  { tipo: "P", re: /pro.?labore/, codigo: "4.1.06" },
  { tipo: "P", re: /encargo|\binss\b|fgts|previdenc/, codigo: "4.1.02" },
  { tipo: "P", re: /ferias|13o|decimo/, codigo: "4.1.04" },
  { tipo: "P", re: /rescis/, codigo: "4.1.05" },
  { tipo: "P", re: /beneficio|vale (transporte|refeicao|alimentacao)/, codigo: "4.1.03" },
  { tipo: "P", re: /salari|folha/, codigo: "4.1.01" },
  { tipo: "P", re: /aluguel/, codigo: "4.2.01" },
  { tipo: "P", re: /condomin/, codigo: "4.2.02" },
  { tipo: "P", re: /iptu/, codigo: "4.2.03" },
  { tipo: "P", re: /energia|\bluz\b/, codigo: "4.2.04" },
  { tipo: "P", re: /\bagua\b/, codigo: "4.2.05" },
  { tipo: "P", re: /manutenc/, codigo: "4.2.06" },
  { tipo: "P", re: /agencia/, codigo: "4.4.02" },
  { tipo: "P", re: /marketing|publicid|anuncio|propaganda/, codigo: "4.4.01" },
  { tipo: "P", re: /contab|contador/, codigo: "4.3.01" },
  { tipo: "P", re: /sistema|software/, codigo: "4.3.03" },
  { tipo: "P", re: /telefon|internet/, codigo: "4.3.04" },
  { tipo: "P", re: /escritorio/, codigo: "4.3.05" },
  { tipo: "P", re: /correio|cartorio/, codigo: "4.3.06" },
  { tipo: "P", re: /honorar/, codigo: "4.3.02" },
  { tipo: "P", re: /juro/, codigo: "5.1" },
  { tipo: "P", re: /\biof\b/, codigo: "5.4" },
  { tipo: "P", re: /antecipa/, codigo: "5.3" },
  { tipo: "P", re: /tarifa|banc/, codigo: "5.2" },
  { tipo: "P", re: /emprest|financiam/, codigo: "7.2" },
  { tipo: "P", re: /distribuic\w* de lucro|dividendo/, codigo: "7.3" },
  { tipo: "P", re: /equipament|investiment|imobiliz/, codigo: "7.1" },
];

/** Para o teste garantir que toda sugestão aponta para uma folha do plano. */
export const CODIGOS_SUGERIDOS = [...new Set(RULES.map((r) => r.codigo))];

export type ContaSugerivel = Pick<ChartAccount, "codigo" | "grupoDre" | "aceitaLancamento" | "palavrasChave" | "ativo">;

const SO_SAIDA = new Set(["DEDUCAO", "CUSTO_DIRETO", "DESPESA_PESSOAL", "DESPESA_OCUPACAO", "DESPESA_ADMIN", "DESPESA_MARKETING", "IMPOSTO_LUCRO"]);
const palavrasDoModelo = new Map<string, Set<string>>(DEFAULT_CHART.map((c) => [c.codigo, new Set(c.palavrasChave)]));

/** Conta com a palavra-chave mais longa que aparece inteira no nome (aceita plural); empate entre contas = nenhuma. */
function porPalavra(n: string, contas: ContaSugerivel[], daEmpresa: boolean): string | null {
  const texto = ` ${n} `;
  let tam = 0;
  let achadas = new Set<string>();
  for (const c of contas)
    for (const p of c.palavrasChave) {
      if ((palavrasDoModelo.get(c.codigo)?.has(p) ?? false) === daEmpresa) continue;
      if (!p || p.length < tam || ![" ", "s ", "es "].some((fim) => texto.includes(` ${p}${fim}`))) continue;
      if (p.length > tam) {
        tam = p.length;
        achadas = new Set<string>();
      }
      achadas.add(c.codigo);
    }
  return achadas.size === 1 ? [...achadas][0] : null;
}

export function suggestChartCode(nome: string, tipo: "R" | "P", plano: ContaSugerivel[] = DEFAULT_CHART): string | null {
  const n = normalizarTexto(nome);
  const contas = plano.filter((c) => c.aceitaLancamento && c.ativo !== false && (tipo === "R" ? !SO_SAIDA.has(c.grupoDre) : c.grupoDre !== "RECEITA_BRUTA"));
  const existe = new Set(contas.map((c) => c.codigo));
  const regra = RULES.find((r) => (r.tipo === "*" || r.tipo === tipo) && r.re.test(n))?.codigo;
  return porPalavra(n, contas, true) ?? (regra && existe.has(regra) ? regra : null) ?? porPalavra(n, contas, false);
}
