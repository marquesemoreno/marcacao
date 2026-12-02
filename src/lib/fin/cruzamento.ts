/** Cruzamento entre módulos, versão clínica (Prioridade 2, item 11): o que foi faturado no ERP
 * (guias por convênio, pela ponte) × as notas emitidas × o que entrou no banco, no mesmo mês.
 * Mostra convênio faturado sem nota, faturado que não entrou e particular sem nota.
 * A nota de pessoa física não guarda o paciente (LGPD), então o particular só fecha no total. */
import { formatBRL, reaisToCentavos } from "./money";

export type EntradaCruzamento = {
  /** id do convênio no ERP → nome */
  convenios: Record<string, string>;
  /** [AAAA-MM-DD, id do convênio, valor em reais] (formato da ponte) */
  guias: [string, string, number][];
  /** Notas EMITIDAS e válidas no mês. */
  notas: { tomadorTipo: string | null; tomadorDocumento: string | null; tomadorNome: string | null; valorCentavos: number }[];
  /** Entradas de dinheiro no banco no mês (sem transferência entre contas). */
  recebidos: { valorCentavos: number; descricao: string | null }[];
};

export type LinhaConvenio = {
  nome: string;
  faturadoCentavos: number;
  notaCentavos: number;
  /** null no particular: o banco não diz de qual paciente veio. */
  recebidoCentavos: number | null;
  semNotaCentavos: number;
  naoRecebidoCentavos: number | null;
};

const normalizar = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
const GENERICAS = new Set(["plano", "planos", "saude", "assistencia", "medica", "medico", "convenio", "cooperativa", "coop", "seguros", "seguro", "dos", "das"]);
const palavras = (s: string) => normalizar(s).split(/[^a-z0-9]+/).filter((p) => p.length >= 3 && !GENERICAS.has(p));
const ehParticular = (nome: string) => normalizar(nome).includes("particular");

/** Convênio a que um texto (nome do tomador, descrição do extrato) pertence: a 1ª palavra
 * própria do nome tem de aparecer; entre vários, ganha o que tem mais palavras no texto. */
function donoDoTexto(texto: string | null, nomes: string[]): string | null {
  if (!texto) return null;
  const t = normalizar(texto);
  let melhor: { nome: string; pontos: number } | null = null;
  for (const nome of nomes) {
    const ps = palavras(nome);
    if (!ps.length || !t.includes(ps[0])) continue;
    const pontos = ps.filter((p) => t.includes(p)).length;
    if (!melhor || pontos > melhor.pontos) melhor = { nome, pontos };
  }
  return melhor?.nome ?? null;
}

export function cruzarMes(e: EntradaCruzamento) {
  const faturado = new Map<string, number>();
  for (const [, conv, valor] of e.guias) {
    const nome = e.convenios[conv] ?? `Convênio ${conv}`;
    faturado.set(nome, (faturado.get(nome) ?? 0) + reaisToCentavos(valor));
  }
  const ordem = [...faturado.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n);
  const convenios = ordem.filter((n) => !ehParticular(n));
  const particular = ordem.find(ehParticular) ?? null;

  const nota = new Map<string, number>();
  let notasPf = 0;
  let notasOutros = 0;
  for (const n of e.notas) {
    if (n.tomadorTipo === "PF") {
      notasPf += n.valorCentavos;
      continue;
    }
    const dono = donoDoTexto(n.tomadorNome, convenios);
    if (dono) nota.set(dono, (nota.get(dono) ?? 0) + n.valorCentavos);
    else notasOutros += n.valorCentavos;
  }
  const recebido = new Map<string, number>();
  for (const r of e.recebidos) {
    const dono = donoDoTexto(r.descricao, convenios);
    if (dono) recebido.set(dono, (recebido.get(dono) ?? 0) + r.valorCentavos);
  }

  const porConvenio: LinhaConvenio[] = ordem.map((nome) => {
    const fat = faturado.get(nome)!;
    if (nome === particular) {
      return { nome, faturadoCentavos: fat, notaCentavos: notasPf, recebidoCentavos: null, semNotaCentavos: Math.max(0, fat - notasPf), naoRecebidoCentavos: null };
    }
    const nt = nota.get(nome) ?? 0;
    const rc = recebido.get(nome) ?? 0;
    return { nome, faturadoCentavos: fat, notaCentavos: nt, recebidoCentavos: rc, semNotaCentavos: Math.max(0, fat - nt), naoRecebidoCentavos: Math.max(0, fat - rc) };
  });

  const achados = porConvenio
    .map((c): { valor: number; texto: string } | null => {
      if (c.nome === particular)
        return c.semNotaCentavos > 0
          ? { valor: c.semNotaCentavos, texto: `Particular: ${formatBRL(c.semNotaCentavos)} de atendimentos sem nota (faturado ${formatBRL(c.faturadoCentavos)}, notas para pessoa física ${formatBRL(c.notaCentavos)}).` }
          : null;
      if (c.semNotaCentavos > 0) return { valor: c.semNotaCentavos, texto: `${c.nome}: ${formatBRL(c.semNotaCentavos)} faturados sem nota emitida.` };
      if (c.naoRecebidoCentavos) return { valor: c.naoRecebidoCentavos, texto: `${c.nome}: ${formatBRL(c.naoRecebidoCentavos)} faturados ainda não entraram no banco neste mês.` };
      return null;
    })
    .filter((x): x is { valor: number; texto: string } => !!x)
    .sort((a, b) => b.valor - a.valor)
    .map((x) => x.texto);

  return {
    totais: {
      faturadoCentavos: [...faturado.values()].reduce((s, v) => s + v, 0),
      notasCentavos: e.notas.reduce((s, n) => s + n.valorCentavos, 0),
      recebidoCentavos: e.recebidos.reduce((s, r) => s + r.valorCentavos, 0),
    },
    porConvenio,
    notasOutrosCentavos: notasOutros,
    achados,
  };
}
