/** Auditoria de lançamentos (contas a pagar): regras puras que apontam o que está errado ou
 * esquecido antes do fechamento. Cada achado diz a conta, o tipo e o texto para quem corrige. */
import { formatBRL } from "./money";
import { serveParaSaida, type DreGroup } from "./chart-of-accounts";

export type TipoAchado = "VENCIDO_SEM_BAIXA" | "BAIXA_FALTANDO" | "GRUPO_ERRADO" | "PAGO_EM_PARTE" | "VALOR_FORA_DA_MEDIA" | "SEM_CENTRO";
export type Gravidade = "ALTA" | "MEDIA" | "BAIXA";

export const ROTULO_ACHADO: Record<TipoAchado, string> = {
  VENCIDO_SEM_BAIXA: "Vencida sem pagamento",
  BAIXA_FALTANDO: "Baixa faltando",
  GRUPO_ERRADO: "Conta em grupo errado",
  PAGO_EM_PARTE: "Paga em parte",
  VALOR_FORA_DA_MEDIA: "Valor fora da média",
  SEM_CENTRO: "Sem centro de custo",
};

const GRAVIDADE: Record<TipoAchado, Gravidade> = {
  VENCIDO_SEM_BAIXA: "ALTA",
  BAIXA_FALTANDO: "ALTA",
  GRUPO_ERRADO: "ALTA",
  PAGO_EM_PARTE: "MEDIA",
  VALOR_FORA_DA_MEDIA: "MEDIA",
  SEM_CENTRO: "BAIXA",
};
const ORDEM: TipoAchado[] = ["VENCIDO_SEM_BAIXA", "BAIXA_FALTANDO", "GRUPO_ERRADO", "PAGO_EM_PARTE", "VALOR_FORA_DA_MEDIA", "SEM_CENTRO"];

export type TituloAuditoria = {
  id: string;
  descricao: string;
  etapa: string;
  vencimento: string | null;
  forma: string | null;
  valorCentavos: number;
  /** Fornecedor (ou a conta do plano, sem fornecedor): a base do "valor de costume". */
  grupoChave: string | null;
  /** Já tem algum pagamento vivo. */
  temBaixa: boolean;
  rateios: { conta: string; grupoDre: string; centroCustoId: string | null }[];
};
export type Achado = { tituloId: string; tipo: TipoAchado; gravidade: Gravidade; texto: string };

const FECHADA = new Set(["PAGO", "CONCILIADO", "CANCELADO"]);
/** Pagamento que sai sozinho do banco: vencido sem baixa quase sempre já foi pago. */
const AUTOMATICA = new Set(["DEBITO_AUTOMATICO", "CARTAO_CREDITO"]);
const MIN_HISTORICO = 3;
const FATOR = 2;

const br = (ymd: string) => ymd.split("-").reverse().join("/");
const dias = (de: string, ate: string) => Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86_400_000);
function mediana(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}
const vezes = (x: number) => x.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

export function auditarLancamentos(titulos: TituloAuditoria[], hoje: string, opcoes: { temCentros: boolean }): Achado[] {
  const achados: Achado[] = [];
  const add = (tituloId: string, tipo: TipoAchado, texto: string) => achados.push({ tituloId, tipo, gravidade: GRAVIDADE[tipo], texto });
  const vivos = titulos.filter((t) => t.etapa !== "CANCELADO");

  // Valores por fornecedor, para o "valor de costume".
  const porGrupo = new Map<string, TituloAuditoria[]>();
  for (const t of vivos) if (t.grupoChave) porGrupo.set(t.grupoChave, [...(porGrupo.get(t.grupoChave) ?? []), t]);

  for (const t of vivos) {
    const aberta = !FECHADA.has(t.etapa);
    if (aberta && t.vencimento && t.vencimento < hoje) {
      const d = dias(t.vencimento, hoje);
      const quando = `${br(t.vencimento)} (${d} dia${d === 1 ? "" : "s"})`;
      if (t.temBaixa) add(t.id, "PAGO_EM_PARTE", `Venceu em ${quando} e foi paga só em parte.`);
      else if (t.forma && AUTOMATICA.has(t.forma)) add(t.id, "BAIXA_FALTANDO", `Venceu em ${quando} no ${t.forma === "DEBITO_AUTOMATICO" ? "débito automático" : "cartão"}: o dinheiro já deve ter saído. Registre o pagamento.`);
      else add(t.id, "VENCIDO_SEM_BAIXA", `Venceu em ${quando} e não tem pagamento.`);
    }
    const errada = t.rateios.find((r) => !serveParaSaida(r.grupoDre as DreGroup));
    if (errada) add(t.id, "GRUPO_ERRADO", `A conta do plano "${errada.conta}" é de ${errada.grupoDre === "RECEITA_BRUTA" ? "receita" : "transferência"} e não serve para conta a pagar.`);
    if (aberta && t.grupoChave) {
      const outros = (porGrupo.get(t.grupoChave) ?? []).filter((o) => o.id !== t.id).map((o) => o.valorCentavos);
      if (outros.length >= MIN_HISTORICO) {
        const med = mediana(outros);
        if (med > 0 && (t.valorCentavos > med * FATOR || t.valorCentavos * FATOR < med)) {
          add(t.id, "VALOR_FORA_DA_MEDIA", `${formatBRL(t.valorCentavos)} é ${vezes(t.valorCentavos / med)}× o valor de costume deste fornecedor (${formatBRL(med)}).`);
        }
      }
    }
    if (opcoes.temCentros && t.rateios.some((r) => !r.centroCustoId)) add(t.id, "SEM_CENTRO", "Uma ou mais linhas do rateio estão sem centro de custo.");
  }

  const g = { ALTA: 0, MEDIA: 1, BAIXA: 2 };
  const venc = new Map(titulos.map((t) => [t.id, t.vencimento ?? "9999"]));
  return achados.sort((a, b) => g[a.gravidade] - g[b.gravidade] || ORDEM.indexOf(a.tipo) - ORDEM.indexOf(b.tipo) || venc.get(a.tituloId)!.localeCompare(venc.get(b.tituloId)!));
}

/** Contagem por tipo, para os filtros da tela. */
export function contarAchados(achados: Achado[]): Partial<Record<TipoAchado, number>> {
  const c: Partial<Record<TipoAchado, number>> = {};
  for (const a of achados) c[a.tipo] = (c[a.tipo] ?? 0) + 1;
  return c;
}
