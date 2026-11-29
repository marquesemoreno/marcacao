/** Semáforo da carteira do BPO (/bpo): um olhar por cliente para saber onde agir primeiro.
 * Regras simples e explicáveis — cada cor vem com o motivo em texto. */
import { daysBetween } from "./open-items";

export type HealthColor = "verde" | "amarelo" | "vermelho" | "cinza";
export type HealthAlert = { nivel: Exclude<HealthColor, "verde">; texto: string };

export type HealthInput = {
  hoje: string;
  /** Resposta da ponte da clínica: ok, sem as rotas do financeiro, ou fora do ar. */
  ponte: "ok" | "unavailable" | "error";
  ultimaBaixa: string | null;
  /** Mês fechado analisado (AAAA-MM), normalmente o anterior. */
  mes: string;
  contasSemClassificacao: number;
  receitaCentavos: number;
  resultadoCentavos: number;
  vencidoPagarCentavos: number;
};

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const mesLabel = (ym: string) => `${MESES[Number(ym.slice(5, 7)) - 1]}/${ym.slice(2, 4)}`;
const PESO: Record<HealthColor, number> = { verde: 0, cinza: 1, amarelo: 2, vermelho: 3 };

export function portfolioHealth(i: HealthInput): { cor: HealthColor; alertas: HealthAlert[] } {
  if (i.ponte === "unavailable") return { cor: "cinza", alertas: [{ nivel: "cinza", texto: "O sistema da clínica não está conectado ao financeiro" }] };
  if (i.ponte === "error") return { cor: "vermelho", alertas: [{ nivel: "vermelho", texto: "O sistema da clínica não respondeu" }] };

  const alertas: HealthAlert[] = [];
  if (i.ultimaBaixa === null) alertas.push({ nivel: "amarelo", texto: "Nenhuma baixa no sistema" });
  else {
    const dias = daysBetween(i.ultimaBaixa.slice(0, 10), i.hoje);
    if (dias > 30) alertas.push({ nivel: "vermelho", texto: `Sem baixa no sistema há ${dias} dias` });
    else if (dias > 7) alertas.push({ nivel: "amarelo", texto: `Sem baixa no sistema há ${dias} dias` });
  }

  if (i.receitaCentavos <= 0) alertas.push({ nivel: "amarelo", texto: `Sem receita lançada em ${mesLabel(i.mes)}` });
  else if (i.resultadoCentavos < 0) alertas.push({ nivel: "vermelho", texto: `Prejuízo em ${mesLabel(i.mes)}` });

  if (i.contasSemClassificacao > 0)
    alertas.push({
      nivel: "amarelo",
      texto: `${i.contasSemClassificacao} ${i.contasSemClassificacao === 1 ? "conta" : "contas"} sem classificação na DRE`,
    });
  if (i.vencidoPagarCentavos > 0) alertas.push({ nivel: "amarelo", texto: "Contas a pagar vencidas em aberto" });

  alertas.sort((a, b) => PESO[b.nivel] - PESO[a.nivel]);
  return { cor: alertas[0]?.nivel ?? "verde", alertas };
}
