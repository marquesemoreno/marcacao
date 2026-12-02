/** Tarefas do BPO (Prioridade 3, item 13): um "Mission Control" enxuto, por cliente, com
 * responsável e prazo, e o roteiro do fechamento do mês gerado de uma vez. Sem Gantt nem RACI.
 * Regras puras. */

export type TarefaBase = { id: string; titulo: string; prazo: string | null; concluidaEm: string | null };
export type SituacaoTarefa = "FEITA" | "ATRASADA" | "HOJE" | "SEMANA" | "DEPOIS";

const somaDias = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export function situacaoTarefa(t: TarefaBase, hoje: string): SituacaoTarefa {
  if (t.concluidaEm) return "FEITA";
  if (!t.prazo) return "DEPOIS";
  if (t.prazo < hoje) return "ATRASADA";
  if (t.prazo === hoje) return "HOJE";
  return t.prazo <= somaDias(hoje, 7) ? "SEMANA" : "DEPOIS";
}

/** Abertas por prazo (sem prazo no fim); feitas por último, a mais recente primeiro. */
export function ordenarTarefas<T extends TarefaBase>(lista: T[]): T[] {
  return [...lista].sort((a, b) => {
    if (!!a.concluidaEm !== !!b.concluidaEm) return a.concluidaEm ? 1 : -1;
    if (a.concluidaEm && b.concluidaEm) return b.concluidaEm.localeCompare(a.concluidaEm);
    if (a.prazo !== b.prazo) return !a.prazo ? 1 : !b.prazo ? -1 : a.prazo.localeCompare(b.prazo);
    return a.titulo.localeCompare(b.titulo, "pt-BR");
  });
}

export function resumoTarefas(lista: TarefaBase[], hoje: string): { abertas: number; atrasadas: number; hoje: number } {
  const s = lista.map((t) => situacaoTarefa(t, hoje));
  return { abertas: s.filter((x) => x !== "FEITA").length, atrasadas: s.filter((x) => x === "ATRASADA").length, hoje: s.filter((x) => x === "HOJE").length };
}

/** Passos do fechamento de um mês. `dia` = prazo no mês seguinte; `aba` = onde se faz. */
export const ROTEIRO_FECHAMENTO = [
  { chave: "conciliar", titulo: "Conciliar os extratos", dia: 5, aba: "conciliacao" },
  { chave: "espera", titulo: "Identificar o que está em Banco a identificar", dia: 5, aba: "conciliacao" },
  { chave: "classificar", titulo: "Classificar as contas novas do sistema da clínica", dia: 5, aba: "dre" },
  { chave: "obrigatorias", titulo: "Conferir as contas obrigatórias", dia: 6, aba: "cadastros" },
  { chave: "auditoria", titulo: "Corrigir os achados da auditoria de lançamentos", dia: 7, aba: "pagar" },
  { chave: "cruzamento", titulo: "Conferir o cruzamento atendido × nota × banco", dia: 8, aba: "cruzamento" },
  { chave: "dre", titulo: "Revisar a DRE e a palavra do analista e mandar ao cliente", dia: 10, aba: "dre" },
] as const;
export type ChaveRoteiro = (typeof ROTEIRO_FECHAMENTO)[number]["chave"];

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const rotuloMes = (ym: string) => `${MESES[Number(ym.slice(5, 7)) - 1]}/${ym.slice(2, 4)}`;

/** O que falta gerar do roteiro do fechamento de `mes` (AAAA-MM), já com prazo e título. */
export function roteiroFaltante(mes: string, chavesExistentes: string[]): { chave: string; titulo: string; prazo: string; mesRef: string; aba: string }[] {
  const [y, m] = mes.split("-").map(Number);
  const seguinte = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
  const tem = new Set(chavesExistentes);
  return ROTEIRO_FECHAMENTO.filter((p) => !tem.has(p.chave)).map((p) => ({
    chave: p.chave,
    titulo: `${p.titulo} — fechamento de ${rotuloMes(mes)}`,
    prazo: `${seguinte}-${String(p.dia).padStart(2, "0")}`,
    mesRef: mes,
    aba: p.aba,
  }));
}

/** Aba do passo do roteiro (para o link da tarefa), ou null para tarefa avulsa. */
export const abaDaChave = (chave: string | null) => ROTEIRO_FECHAMENTO.find((p) => p.chave === chave)?.aba ?? null;
