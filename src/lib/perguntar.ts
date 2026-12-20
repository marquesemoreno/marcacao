/** Janela de confirmação do painel, no lugar de window.confirm/prompt: `if (!(await confirmar({...}))) return;`
 * O estado fica fora do React de propósito: várias telas perguntam de dentro de useTransition, e ali um
 * setState comum só apareceria depois que a ação terminasse — a janela nunca abriria. */

type Base = { titulo: string; texto?: string; /** Botão que confirma: o verbo da ação. */ acao: string; /** Só nas telas que também funcionam em inglês. */ cancelar?: string; perigo?: boolean };
type ComCampo = Base & { /** Rótulo do campo. */ campo: string; dica?: string; inicial?: string; tipo?: "texto" | "codigo" | "numero"; min?: number; max?: number; /** Aceita em branco. */ opcional?: boolean };
export type Pedido = Base & Partial<ComCampo> & { id: number };

type Estado = { aberto: boolean; pedido: Pedido | null };
const FECHADO: Estado = { aberto: false, pedido: null };

let estado: Estado = FECHADO;
let resolver: ((r: string | null) => void) | null = null;
let seq = 0;
const ouvintes = new Set<() => void>();

const mudar = (e: Estado) => {
  estado = e;
  ouvintes.forEach((f) => f());
};

export const estadoAtual = () => estado;
export const estadoServidor = () => FECHADO;
export const ouvir = (f: () => void) => {
  ouvintes.add(f);
  return () => void ouvintes.delete(f);
};

/** A janela responde por aqui; null é cancelar. O pedido continua no estado para a janela não esvaziar ao fechar. */
export function responder(r: string | null) {
  if (!resolver) return;
  const fim = resolver;
  resolver = null;
  mudar({ ...estado, aberto: false });
  fim(r);
}

function perguntar(p: Base & Partial<ComCampo>): Promise<string | null> {
  responder(null);
  return new Promise((ok) => {
    resolver = ok;
    mudar({ aberto: true, pedido: { ...p, id: ++seq } });
  });
}

export const confirmar = async (p: Base) => (await perguntar(p)) !== null;
export const pedirTexto = async (p: ComCampo) => (await perguntar(p))?.trim() ?? null;
export const pedirCodigo2fa = (texto: string) => pedirTexto({ titulo: "Código de verificação", texto, acao: "Confirmar", campo: "Código do app de verificação", tipo: "codigo" });
