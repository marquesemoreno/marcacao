/** Quem pode o quê no financeiro (docs/PLANO_MODULO_FINANCEIRO.md §3.1).
 * O tenant do módulo é a entidade financeira, não a clínica. Uma pessoa chega a uma
 * entidade por um de três caminhos, nesta ordem de prioridade:
 *   1. membro ativo do escritório de BPO dono da entidade (sócio, analista, contador);
 *   2. acesso direto à entidade (gestor do cliente, profissional);
 *   3. usuário com função Gestão na clínica ligada à entidade → gestor. */

export const FIN_OFFICE_ROLES = ["SOCIO", "ANALISTA", "CONTADOR_LEITURA"] as const;
export const FIN_ENTITY_ROLES = ["GESTOR", "PROFISSIONAL"] as const;
export type FinOfficeRole = (typeof FIN_OFFICE_ROLES)[number];
export type FinEntityRole = (typeof FIN_ENTITY_ROLES)[number];
export type FinRole = FinOfficeRole | FinEntityRole;

export type FinPermission =
  | "fin.ver"
  | "fin.lancar"
  | "fin.aprovar_pagamento"
  | "fin.conciliar"
  | "fin.fechar_mes"
  | "fin.reabrir_mes"
  | "fin.config"
  | "fin.repasse.ver_proprio";

const MATRIX: Record<FinRole, FinPermission[]> = {
  SOCIO: [
    "fin.ver",
    "fin.lancar",
    "fin.aprovar_pagamento",
    "fin.conciliar",
    "fin.fechar_mes",
    "fin.reabrir_mes",
    "fin.config",
    "fin.repasse.ver_proprio",
  ],
  // Prepara o fechamento, mas quem fecha e reabre é o sócio (revisor ≠ preparador).
  ANALISTA: ["fin.ver", "fin.lancar", "fin.conciliar"],
  // Só leitura e exportação.
  CONTADOR_LEITURA: ["fin.ver"],
  GESTOR: ["fin.ver", "fin.aprovar_pagamento"],
  // Só o próprio repasse e a própria produção.
  PROFISSIONAL: ["fin.repasse.ver_proprio"],
};

export function finCan(role: FinRole | null, permission: FinPermission): boolean {
  return role !== null && MATRIX[role].includes(permission);
}

/** Balanço (bens, linhas) e Precificação: o escritório lança; a gestão da clínica também,
 * a menos que o BPO tenha travado este cliente (fin_travas_gestao). */
export function podeCadastrarGerencial(role: FinRole | null, travado: boolean): boolean {
  return finCan(role, "fin.lancar") || (role === "GESTOR" && !travado);
}

export type FinAccessInput = {
  entidade: { id: string; escritorioId: string | null; clinicId: string | null };
  user: { clinicId: string | null; clinicRole: string | null };
  /** Vínculo do usuário com um escritório (fin_membros), se houver. */
  membroEscritorio: { escritorioId: string; papel: FinOfficeRole; ativo: boolean } | null;
  /** Linha de fin_entidade_acessos desta entidade para o usuário, se houver. */
  acessoDireto: FinEntityRole | null;
};

/** Papel efetivo do usuário nesta entidade, ou null se ele não tem acesso. */
export function resolveFinRole({ entidade, user, membroEscritorio, acessoDireto }: FinAccessInput): FinRole | null {
  if (membroEscritorio?.ativo && entidade.escritorioId && membroEscritorio.escritorioId === entidade.escritorioId) {
    return membroEscritorio.papel;
  }
  if (acessoDireto) return acessoDireto;
  if (entidade.clinicId && user.clinicId === entidade.clinicId && user.clinicRole === "GESTAO") return "GESTOR";
  return null;
}
