/** Regras SE/ENTÃO da conciliação (B4b): "SE a descrição contém TARIFA, ENTÃO lance como tarifa".
 * A regra só sugere; quem concilia confirma (na linha ou no lote das sugestões fortes). */

export type CampoRegra = "DESCRICAO" | "DOCUMENTO" | "VALOR" | "CNPJ_CPF";
export type OperadorRegra = "CONTEM" | "IGUAL" | "MAIOR" | "MENOR" | "ENTRE";
export type CondicaoRegra = { campo: CampoRegra; operador: OperadorRegra; texto?: string; centavos?: number; centavosAte?: number };
export type AcaoRegra = "DESPESA" | "TARIFA" | "IGNORAR";
export type SentidoRegra = "ENTRADA" | "SAIDA" | "AMBOS";
export type DespesaRegra = { contaId: string; centroCustoId?: string | null; contraparteId?: string | null; descricao: string };

export type RegraConciliacao = {
  id: string;
  nome: string;
  ordem: number;
  ativa: boolean;
  contaBancariaId: string | null;
  sentido: SentidoRegra;
  juncao: "TODAS" | "QUALQUER";
  condicoes: CondicaoRegra[];
  acao: AcaoRegra;
  despesa?: DespesaRegra | null;
};
export type LinhaParaRegra = { id: string; contaBancariaId: string; valorCentavos: number; descricao: string | null; documento: string | null };

export const ROTULO_CAMPO: Record<CampoRegra, string> = { DESCRICAO: "Descrição", DOCUMENTO: "Documento", VALOR: "Valor", CNPJ_CPF: "CNPJ/CPF" };
export const ROTULO_OPERADOR: Record<OperadorRegra, string> = { CONTEM: "contém", IGUAL: "é igual a", MAIOR: "maior que", MENOR: "menor que", ENTRE: "entre" };
export const ROTULO_ACAO: Record<AcaoRegra, string> = { DESPESA: "Lançar despesa", TARIFA: "Lançar tarifa", IGNORAR: "Ignorar a linha" };
export const OPERADORES_DO_CAMPO: Record<CampoRegra, OperadorRegra[]> = {
  DESCRICAO: ["CONTEM", "IGUAL"],
  DOCUMENTO: ["CONTEM", "IGUAL"],
  VALOR: ["IGUAL", "MAIOR", "MENOR", "ENTRE"],
  CNPJ_CPF: ["CONTEM"],
};
export const MAX_CONDICOES = 5;

const normal = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
const digitos = (s: string) => s.replace(/\D/g, "");
/** Junta números separados por pontuação (12.345.678/0001-90 → 12345678000190), mas não números separados por espaço. */
const semPontuacaoEntreDigitos = (s: string) => s.replace(/(?<=\d)[.\-/](?=\d)/g, "");

function condicaoBate(c: CondicaoRegra, l: LinhaParaRegra): boolean {
  if (c.campo === "VALOR") {
    const v = Math.abs(l.valorCentavos);
    const a = c.centavos ?? NaN;
    if (c.operador === "IGUAL") return v === a;
    if (c.operador === "MAIOR") return v > a;
    if (c.operador === "MENOR") return v < a;
    if (c.operador === "ENTRE") return v >= a && v <= (c.centavosAte ?? NaN);
    return false;
  }
  if (c.campo === "CNPJ_CPF") {
    const alvo = digitos(c.texto ?? "");
    if (!alvo) return false;
    return [l.descricao, l.documento].some((t) => t && (semPontuacaoEntreDigitos(t).match(/\d+/g) ?? []).some((n) => n.includes(alvo)));
  }
  const fonte = c.campo === "DESCRICAO" ? l.descricao : l.documento;
  const texto = normal(c.texto ?? "");
  if (!fonte || !texto) return false;
  const f = normal(fonte);
  return c.operador === "IGUAL" ? f === texto : c.operador === "CONTEM" ? f.includes(texto) : false;
}

export function regraBate(r: RegraConciliacao, l: LinhaParaRegra): boolean {
  if (!r.ativa || !r.condicoes.length) return false;
  if (r.contaBancariaId && r.contaBancariaId !== l.contaBancariaId) return false;
  if (r.sentido === "SAIDA" && l.valorCentavos >= 0) return false;
  if (r.sentido === "ENTRADA" && l.valorCentavos <= 0) return false;
  return r.juncao === "QUALQUER" ? r.condicoes.some((c) => condicaoBate(c, l)) : r.condicoes.every((c) => condicaoBate(c, l));
}

/** Para cada linha, a primeira regra (pela ordem) que bate. */
export function aplicarRegras(regras: RegraConciliacao[], linhas: LinhaParaRegra[]) {
  const ordenadas = [...regras].sort((a, b) => a.ordem - b.ordem || a.id.localeCompare(b.id));
  const saida: { linhaId: string; regraId: string; acao: AcaoRegra }[] = [];
  for (const l of linhas) {
    const r = ordenadas.find((x) => regraBate(x, l));
    if (r) saida.push({ linhaId: l.id, regraId: r.id, acao: r.acao });
  }
  return saida;
}

/** Palavras do jeito de pagar ("PIX ENVIADO", "DEB AUTOMATICO") e da razão social, que não dizem quem recebeu. */
const RUIDO_BANCO = new Set([
  "PIX", "ENVIADO", "ENVIADA", "RECEBIDO", "RECEBIDA", "TED", "DOC", "TEF", "DEB", "DEBITO", "AUTOMATICO", "AUT",
  "PAG", "PAGTO", "PAGAMENTO", "BOLETO", "TIT", "TITULO", "TRANSF", "TRANSFERENCIA", "SISPAG", "CRED", "CREDITO",
  "LTDA", "EIRELI", "ME", "EPP", "SA",
]);

/** Sugestão de texto para "criar regra" a partir da descrição do banco: tira o jeito de pagar,
 * números e razão social; fica até 3 palavras de quem recebeu. */
export function textoParaRegra(descricao: string | null): string {
  return (descricao ?? "")
    .split(/\s+/)
    .filter((p) => p && !/\d/.test(p) && !RUIDO_BANCO.has(normal(p).replace(/[^A-Z]/g, "")))
    .slice(0, 3)
    .join(" ");
}

export type RegraEntrada = Omit<RegraConciliacao, "id" | "ordem" | "ativa">;
const centavosOk = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0;
const texto = (s: unknown, max: number) => (typeof s === "string" ? s.trim().slice(0, max) : "");

/** Valida e limpa o que veio da tela. */
export function validarRegra(e: Record<string, unknown>): { ok: true; regra: RegraEntrada } | { ok: false; erro: string } {
  const nome = texto(e.nome, 80);
  if (!nome) return { ok: false, erro: "Dê um nome à regra." };
  const sentido = e.sentido as SentidoRegra;
  if (!["ENTRADA", "SAIDA", "AMBOS"].includes(sentido)) return { ok: false, erro: "Escolha se vale para entrada, saída ou ambas." };
  const juncao = e.juncao === "QUALQUER" ? "QUALQUER" : "TODAS";
  const acao = e.acao as AcaoRegra;
  if (!["DESPESA", "TARIFA", "IGNORAR"].includes(acao)) return { ok: false, erro: "Escolha o que a regra faz." };
  const brutas = Array.isArray(e.condicoes) ? e.condicoes : [];
  if (!brutas.length) return { ok: false, erro: "Coloque pelo menos uma condição." };
  if (brutas.length > MAX_CONDICOES) return { ok: false, erro: `No máximo ${MAX_CONDICOES} condições.` };
  const condicoes: CondicaoRegra[] = [];
  for (const b of brutas as Record<string, unknown>[]) {
    const campo = b?.campo as CampoRegra;
    const operador = b?.operador as OperadorRegra;
    if (!OPERADORES_DO_CAMPO[campo]?.includes(operador)) return { ok: false, erro: "Condição inválida." };
    if (campo === "VALOR") {
      if (!centavosOk(b.centavos)) return { ok: false, erro: "Informe o valor da condição." };
      if (operador === "ENTRE") {
        if (!centavosOk(b.centavosAte) || b.centavosAte <= b.centavos) return { ok: false, erro: "No “entre”, o segundo valor precisa ser maior." };
        condicoes.push({ campo, operador, centavos: b.centavos, centavosAte: b.centavosAte });
      } else condicoes.push({ campo, operador, centavos: b.centavos });
      continue;
    }
    const t = texto(b.texto, 120);
    if (!t) return { ok: false, erro: "Preencha o texto da condição." };
    if (campo === "CNPJ_CPF" && ![11, 14].includes(digitos(t).length)) return { ok: false, erro: "CNPJ tem 14 dígitos e CPF tem 11." };
    condicoes.push({ campo, operador, texto: t });
  }
  let despesa: DespesaRegra | null = null;
  if (acao === "DESPESA") {
    if (sentido !== "SAIDA") return { ok: false, erro: "Regra de despesa vale só para saídas." };
    const d = (e.despesa ?? {}) as Record<string, unknown>;
    const contaId = texto(d.contaId, 40);
    const descricao = texto(d.descricao, 120);
    if (!contaId) return { ok: false, erro: "Escolha a conta do plano da despesa." };
    if (!descricao) return { ok: false, erro: "Escreva a descrição da despesa." };
    despesa = { contaId, descricao, centroCustoId: texto(d.centroCustoId, 40) || null, contraparteId: texto(d.contraparteId, 40) || null };
  }
  const contaBancariaId = texto(e.contaBancariaId, 40) || null;
  return { ok: true, regra: { nome, sentido, juncao, contaBancariaId, condicoes, acao, despesa } };
}

/** "Descrição contém TARIFA e valor maior que R$ 10,00" — para a lista de regras. */
export function resumoCondicoes(r: Pick<RegraConciliacao, "condicoes" | "juncao">, brl: (c: number) => string) {
  return r.condicoes
    .map((c) => {
      const alvo = c.campo === "VALOR" ? (c.operador === "ENTRE" ? `${brl(c.centavos ?? 0)} e ${brl(c.centavosAte ?? 0)}` : brl(c.centavos ?? 0)) : `“${c.texto}”`;
      return `${ROTULO_CAMPO[c.campo]} ${ROTULO_OPERADOR[c.operador]} ${alvo}`;
    })
    .join(r.juncao === "QUALQUER" ? " ou " : " e ");
}
