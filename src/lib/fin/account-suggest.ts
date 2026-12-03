/** Sugestão de classificação: conta do sistema de origem (ERP/Nibo) → conta do plano padrão,
 * pelo nome. É só sugestão — a gestão confirma na tela antes de valer. Na dúvida, não sugere. */
import { normalizarTexto } from "./chart-of-accounts";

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

export function suggestChartCode(nome: string, tipo: "R" | "P"): string | null {
  const n = normalizarTexto(nome);
  return RULES.find((r) => (r.tipo === "*" || r.tipo === tipo) && r.re.test(n))?.codigo ?? null;
}
