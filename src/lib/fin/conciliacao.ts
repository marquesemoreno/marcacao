/** Conciliação (B4): sugere o par de cada linha do extrato e prova a diferença com o banco.
 * A sugestão nunca concilia sozinha: quem concilia confirma (em uma linha ou em lote). */

export type LinhaExtrato = { id: string; data: string; valorCentavos: number; descricao: string | null };
export type MovimentoAberto = { id: string; dataCaixa: string; valorCentavos: number };
export type ParcelaAberta = { id: string; vencimento: string; saldoCentavos: number; contraparte: string | null; descricao: string; natureza: "PAGAR" | "RECEBER" };
export type Sugestao = { linhaId: string; tipo: "MOVIMENTO" | "PARCELA"; alvoId: string; regra: "VALOR_DATA"; confiancaBp: number };

const JANELA_MOVIMENTO = 3;
const JANELA_VENCIMENTO = 7;

const dias = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;
const normal = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
const PALAVRAS_VAZIAS = new Set(["LTDA", "EIRELI", "SERVICOS", "COMERCIO", "DISTRIBUIDORA", "EMPRESA"]);

/** Alguma palavra forte do nome do fornecedor (4+ letras) aparece na descrição do extrato? */
function nomeNaDescricao(nome: string | null, descricao: string | null) {
  if (!nome || !descricao) return false;
  const d = normal(descricao);
  return normal(nome)
    .split(/[^A-Z0-9]+/)
    .filter((p) => p.length >= 4 && !PALAVRAS_VAZIAS.has(p))
    .some((p) => d.includes(p));
}

type Candidato = Sugestao & { distancia: number };

/** Atribui um para um, do candidato mais forte ao mais fraco. Empate no topo da mesma linha
 * vira confiança baixa (a pessoa escolhe). */
function atribuir(candidatos: Candidato[], usadasLinhas: Set<string>, usadosAlvos: Set<string>): Sugestao[] {
  const porLinha = new Map<string, Candidato[]>();
  for (const c of candidatos) porLinha.set(c.linhaId, [...(porLinha.get(c.linhaId) ?? []), c]);
  const ordenados = [...candidatos].sort((a, b) => b.confiancaBp - a.confiancaBp || a.distancia - b.distancia || a.alvoId.localeCompare(b.alvoId));
  const saida: Sugestao[] = [];
  for (const c of ordenados) {
    if (usadasLinhas.has(c.linhaId) || usadosAlvos.has(c.alvoId)) continue;
    usadasLinhas.add(c.linhaId);
    usadosAlvos.add(c.alvoId);
    const rivais = (porLinha.get(c.linhaId) ?? []).filter((o) => o.alvoId !== c.alvoId && o.confiancaBp === c.confiancaBp && !usadosAlvos.has(o.alvoId));
    const s: Sugestao = { linhaId: c.linhaId, tipo: c.tipo, alvoId: c.alvoId, regra: c.regra, confiancaBp: c.confiancaBp };
    saida.push(rivais.length ? { ...s, confiancaBp: Math.min(s.confiancaBp, 6000) } : s);
  }
  return saida;
}

export function sugerirCasamentos(linhas: LinhaExtrato[], movimentos: MovimentoAberto[], parcelas: ParcelaAberta[]): Sugestao[] {
  const usadasLinhas = new Set<string>();
  const usadosAlvos = new Set<string>();

  // 1º: pagamento já lançado no Conecta (mesmo valor com sinal, até 3 dias).
  const cMov: Candidato[] = [];
  for (const l of linhas)
    for (const m of movimentos) {
      if (m.valorCentavos !== l.valorCentavos) continue;
      const d = dias(l.data, m.dataCaixa);
      if (d > JANELA_MOVIMENTO) continue;
      cMov.push({ linhaId: l.id, tipo: "MOVIMENTO", alvoId: m.id, regra: "VALOR_DATA", confiancaBp: 9500 - 500 * d, distancia: d });
    }
  const saida = atribuir(cMov, usadasLinhas, usadosAlvos);

  // 2º: sem lançamento: saída × conta a pagar, entrada × conta a receber (valor que falta, até 7 dias do vencimento).
  const cPar: Candidato[] = [];
  for (const l of linhas) {
    if (usadasLinhas.has(l.id) || !l.valorCentavos) continue;
    const natureza = l.valorCentavos > 0 ? "RECEBER" : "PAGAR";
    for (const p of parcelas) {
      if (p.natureza !== natureza || p.saldoCentavos !== Math.abs(l.valorCentavos)) continue;
      const d = dias(l.data, p.vencimento);
      if (d > JANELA_VENCIMENTO) continue;
      const base = 8500 - 300 * d + (nomeNaDescricao(p.contraparte, l.descricao) ? 1100 : 0);
      cPar.push({ linhaId: l.id, tipo: "PARCELA", alvoId: p.id, regra: "VALOR_DATA", confiancaBp: Math.min(9500, base), distancia: d });
    }
  }
  return [...saida, ...atribuir(cPar, usadasLinhas, usadosAlvos)];
}

type Soma = { quantidade: number; somaCentavos: number };
const somar = (itens: { valorCentavos: number }[]): Soma => ({ quantidade: itens.length, somaCentavos: itens.reduce((s, i) => s + i.valorCentavos, 0) });

/** Prova "diferença = 0" da conta bancária numa data: saldo do banco (OFX) × saldo do Conecta
 * (inicial + movimentos até a data), com o que explica a diferença. */
export function provaDiferenca(e: {
  saldoInicialCentavos: number;
  ate: string;
  saldoBancoCentavos: number | null;
  movimentos: { valorCentavos: number; data: string; conciliado: boolean }[];
  linhas: { valorCentavos: number; data: string; status: string }[];
}) {
  const movs = e.movimentos.filter((m) => m.data <= e.ate);
  const lins = e.linhas.filter((l) => l.data <= e.ate);
  const saldoConectaCentavos = e.saldoInicialCentavos + movs.reduce((s, m) => s + m.valorCentavos, 0);
  const diferencaCentavos = e.saldoBancoCentavos === null ? null : e.saldoBancoCentavos - saldoConectaCentavos;
  return {
    saldoConectaCentavos,
    saldoBancoCentavos: e.saldoBancoCentavos,
    diferencaCentavos,
    fechou: diferencaCentavos === 0,
    linhasSemLancamento: somar(lins.filter((l) => l.status === "PENDENTE" || l.status === "SUGERIDA")),
    linhasIgnoradas: somar(lins.filter((l) => l.status === "IGNORADA")),
    movimentosSemExtrato: somar(movs.filter((m) => !m.conciliado)),
  };
}
