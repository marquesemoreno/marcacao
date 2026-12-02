/** Conta "Banco a identificar" (conta de espera): o dinheiro que entrou ou saiu do banco sem dono
 * conhecido sai da conciliação para cá, e a conciliação não trava. Cada linha mandada para cá vira
 * uma transferência (banco ↔ espera); ela fica pendente até ser identificada: pagando uma conta pela
 * própria conta de espera ou com um ajuste, que gravam origemId = id da pendência. */

export const APELIDO_ESPERA = "Banco a identificar";
export const TIPO_ESPERA = "ESPERA";

export type MovEspera = { id: string; tipo: string; valorCentavos: number; origemId: string | null; data: string; descricao: string | null; estornado: boolean };
export type PendenciaEspera = { id: string; data: string; descricao: string | null; sentido: "ENTRADA" | "SAIDA"; valorCentavos: number; dias: number };

const diasEntre = (de: string, ate: string) => Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86_400_000);

/** origemId da identificação: o id da pendência; depois de um estorno, "id:2", "id:3"… (a chave é única). */
export const chaveIdentificacao = (pendenciaId: string, anteriores: number) => (anteriores ? `${pendenciaId}:${anteriores + 1}` : pendenciaId);

export function pendenciasEspera(movs: MovEspera[], hoje: string): { itens: PendenciaEspera[]; saldoCentavos: number; maisAntigoDias: number | null } {
  const vivos = movs.filter((m) => !m.estornado && m.tipo !== "ESTORNO");
  const resolvidos = new Set(vivos.filter((m) => m.tipo !== "TRANSFERENCIA" && m.origemId).map((m) => m.origemId!.split(":")[0]));
  const itens = vivos
    .filter((m) => m.tipo === "TRANSFERENCIA" && !resolvidos.has(m.id))
    .map((m) => ({
      id: m.id,
      data: m.data,
      descricao: m.descricao,
      // +100 aqui = saiu 100 do banco; −300 aqui = entraram 300 no banco.
      sentido: (m.valorCentavos > 0 ? "SAIDA" : "ENTRADA") as PendenciaEspera["sentido"],
      valorCentavos: Math.abs(m.valorCentavos),
      dias: diasEntre(m.data, hoje),
    }))
    .sort((a, b) => a.data.localeCompare(b.data) || a.id.localeCompare(b.id));
  return {
    itens,
    saldoCentavos: vivos.reduce((s, m) => s + m.valorCentavos, 0),
    maisAntigoDias: itens.length ? Math.max(...itens.map((i) => i.dias)) : null,
  };
}

/** Como a pendência pode ser identificada. Saída sem dono paga uma conta (o valor do banco cabe no
 * que falta dela) ou vira ajuste; entrada sem dono vira ajuste (contas a receber chegam depois). */
export function resolucaoValida(
  p: { sentido: "ENTRADA" | "SAIDA"; valorCentavos: number },
  r: { tipo: "PAGAR_CONTA"; saldoParcelaCentavos: number } | { tipo: "AJUSTE" },
): { ok: true } | { ok: false; erro: string } {
  if (r.tipo === "AJUSTE") return { ok: true };
  if (p.sentido === "ENTRADA") return { ok: false, erro: "Entrada no banco não paga conta a pagar: lance como ajuste." };
  if (p.valorCentavos > r.saldoParcelaCentavos) return { ok: false, erro: "O valor que saiu do banco passa do que falta pagar desta conta." };
  return { ok: true };
}
