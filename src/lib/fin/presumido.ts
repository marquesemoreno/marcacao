/** IRPJ e CSLL do trimestre pelo Lucro Presumido, com o aumento da LC 224/2025: desde 2026 a
 * presunção fica 10% maior (32% → 35,2%) só na receita do trimestre acima de R$ 1,25 mi.
 * IRPJ desde o 1º tri de 2026; CSLL desde o 2º. Fontes: LC 224 art. 4 §§4-5 e art. 14; RFB
 * "Perguntas e respostas — redução de benefícios" V5, Q11-14. Dinheiro em centavos, % em bp.
 * shortcut: uma atividade por empresa e só a receita de vendas/serviços; atividade mista (limite
 * dividido pela receita de cada uma) e receita financeira (entra inteira na base) ficam de fora. */

export type AtividadePresumido = "SERVICOS" | "HOSPITALAR" | "COMERCIO";

export const ATIVIDADES_PRESUMIDO: Record<AtividadePresumido, { rotulo: string; irpjBp: number; csllBp: number }> = {
  SERVICOS: { rotulo: "Serviços em geral (32%)", irpjBp: 3200, csllBp: 3200 },
  HOSPITALAR: { rotulo: "Serviços hospitalares (8% e 12%)", irpjBp: 800, csllBp: 1200 },
  COMERCIO: { rotulo: "Comércio (8% e 12%)", irpjBp: 800, csllBp: 1200 },
};

/** R$ 1,25 mi por trimestre (R$ 5 mi ÷ 4). */
export const LIMITE_TRIMESTRE_CENTAVOS = 125_000_000;
/** Adicional de 10% do IRPJ sobre a base acima de R$ 20 mil × 3 meses. */
const ISENCAO_ADICIONAL_CENTAVOS = 6_000_000;

const parte = (centavos: number, bp: number) => Math.round((centavos * bp) / 10_000);

function calcular(receita: number, a: { irpjBp: number; csllBp: number }, sobeIrpj: boolean, sobeCsll: boolean) {
  const dentro = Math.min(receita, LIMITE_TRIMESTRE_CENTAVOS);
  const excesso = receita - dentro;
  const base = (bp: number, sobe: boolean) => parte(dentro, bp) + parte(excesso, sobe ? (bp * 11) / 10 : bp);
  const baseIrpj = base(a.irpjBp, sobeIrpj);
  const baseCsll = base(a.csllBp, sobeCsll);
  const irpj = parte(baseIrpj, 1500) + parte(Math.max(0, baseIrpj - ISENCAO_ADICIONAL_CENTAVOS), 1000);
  const csll = parte(baseCsll, 900);
  return { baseIrpj, irpj, baseCsll, csll, total: irpj + csll, excessoCentavos: excesso };
}

export function presumidoTrimestre(p: { ano: number; trimestre: 1 | 2 | 3 | 4; atividade: AtividadePresumido; receitaCentavos: number }) {
  const receita = Math.max(0, p.receitaCentavos);
  const a = ATIVIDADES_PRESUMIDO[p.atividade];
  const sobeIrpj = p.ano >= 2026;
  const sobeCsll = p.ano > 2026 || (p.ano === 2026 && p.trimestre >= 2);
  const r = calcular(receita, a, sobeIrpj, sobeCsll);
  return { ...r, sobeIrpj, sobeCsll, acrescimoLc224: r.total - calcular(receita, a, false, false).total };
}
