/** Base interna da clínica (Prioridade 3, item 14): decisões, processos e contratos que a equipe
 * consulta pelo Copiloto da Recepção. NÃO é a base do paciente (clinic-knowledge.ts): nada daqui
 * vai para o atendente nem para sugestão de resposta (trava em clinic-memoria.guard.test.ts).
 * Escala pequena: escolhe as notas por palavras em comum com a pergunta, sem busca vetorial. */

export const TIPOS_MEMORIA = ["DECISAO", "PROCESSO", "CONTRATO", "OUTRO"] as const;
export type TipoMemoria = (typeof TIPOS_MEMORIA)[number];
export const ROTULO_TIPO: Record<TipoMemoria, string> = { DECISAO: "Decisão", PROCESSO: "Processo", CONTRATO: "Contrato", OUTRO: "Outro" };

export type NotaMemoria = { id: string; tipo: TipoMemoria; titulo: string; conteudo: string; atualizadoEm: string };

const VAZIAS = new Set(["que", "qual", "quais", "como", "quando", "onde", "para", "por", "com", "sem", "uma", "uns", "das", "dos", "nas", "nos", "esse", "essa", "isso", "este", "esta", "ele", "ela", "tem", "ter", "foi", "ser", "mais", "menos", "pode", "deve", "sobre"]);
const normalizar = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const palavras = (s: string) => new Set(normalizar(s).split(/[^a-z0-9]+/).filter((p) => p.length >= 3 && !VAZIAS.has(p)));

/** Notas para o prompt: primeiro as que têm mais palavras da pergunta (título vale o dobro),
 * depois as mais recentes, até `limiteChars` (título + conteúdo), sem cortar nota no meio. */
export function memoriaRelevante(notas: NotaMemoria[], pergunta: string, limiteChars: number): NotaMemoria[] {
  const q = palavras(pergunta);
  const pontos = (n: NotaMemoria) => {
    const t = palavras(n.titulo);
    const c = palavras(n.conteudo);
    let s = 0;
    for (const p of q) s += (t.has(p) ? 2 : 0) + (c.has(p) ? 1 : 0);
    return s;
  };
  const ordem = notas
    .map((n) => ({ n, s: pontos(n) }))
    .sort((a, b) => b.s - a.s || b.n.atualizadoEm.localeCompare(a.n.atualizadoEm));
  const out: NotaMemoria[] = [];
  let usado = 0;
  for (const { n } of ordem) {
    const tam = n.titulo.length + n.conteudo.length;
    if (usado + tam > limiteChars) continue;
    out.push(n);
    usado += tam;
  }
  return out;
}

const br = (ymd: string) => ymd.slice(0, 10).split("-").reverse().join("/");

/** Bloco de texto para o prompt do Copiloto da Recepção ("" sem notas). */
export function blocoMemoria(notas: NotaMemoria[]): string {
  return notas.map((n) => `- [${ROTULO_TIPO[n.tipo]}] ${n.titulo} (atualizada em ${br(n.atualizadoEm)}): ${n.conteudo}`).join("\n");
}
