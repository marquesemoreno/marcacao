/** Leitor de planilha CSV (3d): separador ; , ou tabulação, aspas do padrão CSV, UTF-8 ou o
 * Windows-1252 que o Excel brasileiro salva. Colunas viram chave sem acento e em minúsculas. */

export function decodificar(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes); // já tira o BOM
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export const chaveColuna = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

export type Planilha = { colunas: string[]; linhas: { n: number; campos: Record<string, string> }[] };

export function lerCsv(texto: string): Planilha {
  const primeira = texto.split("\n", 1)[0];
  const sep = [";", ",", "\t"].reduce((a, b) => (primeira.split(b).length > primeira.split(a).length ? b : a));

  // Registros com o nº da linha do arquivo em que começam.
  const regs: { n: number; campos: string[] }[] = [];
  let campos: string[] = [];
  let campo = "";
  let aspas = false;
  let linha = 1;
  let inicio = 1;
  const fecha = () => {
    campos.push(campo);
    regs.push({ n: inicio, campos });
    campos = [];
    campo = "";
    inicio = linha;
  };
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') {
        campo += '"';
        i++;
      } else if (c === '"') aspas = false;
      else {
        if (c === "\n") linha++;
        campo += c;
      }
    } else if (c === '"') aspas = true;
    else if (c === sep) {
      campos.push(campo);
      campo = "";
    } else if (c === "\n") {
      linha++;
      fecha();
    } else campo += c; // o \r do Windows sai no trim
  }
  if (campo || campos.length) fecha();

  const [cab, ...resto] = regs;
  if (!cab) return { colunas: [], linhas: [] };
  const colunas = cab.campos.map(chaveColuna);
  return {
    colunas,
    linhas: resto
      .map((r) => ({ n: r.n, campos: Object.fromEntries(colunas.map((k, j) => [k, (r.campos[j] ?? "").trim()])) }))
      .filter((r) => Object.values(r.campos).some(Boolean)),
  };
}
