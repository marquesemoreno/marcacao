/** Sugestão de classificação: conta do sistema de origem (ERP/Nibo) → conta do plano padrão,
 * pelo nome. É só sugestão — a gestão confirma na tela antes de valer. Na dúvida, não sugere. */

type Rule = { tipo: "R" | "P" | "*"; re: RegExp; codigo: string };

// A ordem importa: a primeira regra que casa vence (ex.: honorários médicos antes de honorários).
const RULES: Rule[] = [
  { tipo: "*", re: /transfer/, codigo: "8" },

  { tipo: "R", re: /particular/, codigo: "1.1" },
  { tipo: "R", re: /conven|\bsus\b|planserv|unimed|bradesco|amil|sulamer|cassi|hapvida|plano de saude/, codigo: "1.2" },
  { tipo: "R", re: /exame|imagem|laborat/, codigo: "1.3" },
  { tipo: "R", re: /cirurg|procediment|internac/, codigo: "1.4" },
  { tipo: "R", re: /rendiment|aplicac/, codigo: "5" },
  { tipo: "R", re: /aporte/, codigo: "7.4" },
  { tipo: "R", re: /emprest|financiam/, codigo: "7.2" },

  { tipo: "P", re: /honorar\w* (medic|profission)|repasse/, codigo: "3.1" },
  { tipo: "P", re: /limpeza|higieniz/, codigo: "4.2" }, // antes de "material": material de limpeza é ocupação
  { tipo: "P", re: /material|medicament|opme|insumo|gases? medicin|oxigen/, codigo: "3.2" },
  { tipo: "P", re: /taxa\w* (de )?cart|cartao|\bmdr\b|adquirent/, codigo: "3.3" },
  { tipo: "P", re: /laborat|terceiriz/, codigo: "3.4" },
  { tipo: "P", re: /glosa/, codigo: "2.2" },
  { tipo: "P", re: /irpj|csll|imposto de renda/, codigo: "6" },
  { tipo: "P", re: /\biss\b|\bpis\b|cofins|\bdas\b|simples nacional/, codigo: "2.1" },
  { tipo: "P", re: /salari|folha|encargo|\binss\b|fgts|ferias|13o|decimo|previdenc|beneficio|vale (transporte|refeicao|alimentacao)|pro.?labore|rescis/, codigo: "4.1" },
  { tipo: "P", re: /aluguel|condomin|energia|\bagua\b|\bluz\b|manutenc|limpeza|iptu/, codigo: "4.2" },
  { tipo: "P", re: /marketing|publicid|anuncio|propaganda|agencia/, codigo: "4.4" },
  { tipo: "P", re: /contab|contador|sistema|software|telefon|internet|escritorio|correio|cartorio|honorar/, codigo: "4.3" },
  { tipo: "P", re: /juro|tarifa|banc|\biof\b|antecipa/, codigo: "5" },
  { tipo: "P", re: /emprest|financiam/, codigo: "7.2" },
  { tipo: "P", re: /distribuic\w* de lucro|dividendo/, codigo: "7.3" },
  { tipo: "P", re: /equipament|investiment|imobiliz/, codigo: "7.1" },
];

const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export function suggestChartCode(nome: string, tipo: "R" | "P"): string | null {
  const n = normalize(nome);
  return RULES.find((r) => (r.tipo === "*" || r.tipo === tipo) && r.re.test(n))?.codigo ?? null;
}
