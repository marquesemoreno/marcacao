import { strFromU8, unzipSync } from "fflate";

/** Excel (.xlsx) → o texto CSV que o importador já lê (planilha.ts). Só a 1ª aba, só valores:
 * número vira "1234,50", data vira dd/mm/aaaa, e cada linha continua com o número dela no Excel. */

const MAX_DESCOMPACTADO = 40_000_000;

const ehXlsAntigo = (b: Uint8Array) => b[0] === 0xd0 && b[1] === 0xcf;
export const ehXlsx = (b: Uint8Array) => (b[0] === 0x50 && b[1] === 0x4b) || ehXlsAntigo(b);

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const desescapar = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (todo, e: string) => {
    if (e[0] !== "#") return ENTIDADES[e.toLowerCase()];
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return n <= 0x10ffff ? String.fromCodePoint(n) : todo;
  });
/** Texto de uma célula: junta os trechos <t> (negrito no meio do texto divide em vários). */
const textoDe = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => desescapar(m[1])).join("");
const atributo = (attrs: string, nome: string) => new RegExp(`(?:^|\\s)${nome}="([^"]*)"`).exec(attrs)?.[1];

/** Quais estilos de célula (índice do s="…") são de data: os prontos do Excel ou formato com dia/ano. */
function estilosDeData(xml: string): Set<number> {
  const proprios = new Set(
    [...xml.matchAll(/<numFmt\s([^>]*)>/g)].flatMap((m) => {
      const formato = desescapar(atributo(m[1], "formatCode") ?? "").replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
      return /[dy]/i.test(formato) ? [Number(atributo(m[1], "numFmtId"))] : [];
    }),
  );
  const xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml)?.[1] ?? "";
  return new Set(
    [...xfs.matchAll(/<xf\s([^>]*)>/g)].flatMap((m, i) => {
      const id = Number(atributo(m[1], "numFmtId"));
      return (id >= 14 && id <= 17) || id === 22 || proprios.has(id) ? [i] : [];
    }),
  );
}

const dataDoExcel = (serial: number) => new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86_400_000).toISOString().slice(0, 10).split("-").reverse().join("/");
const coluna = (ref: string) => [...ref.replace(/\d/g, "")].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

export function xlsxParaCsv(bytes: Uint8Array): string {
  if (ehXlsAntigo(bytes)) throw new Error("Este é o Excel antigo (.xls). Abra no Excel, use Salvar como e escolha .xlsx.");
  let arquivos: Record<string, Uint8Array>;
  let total = 0;
  try {
    arquivos = unzipSync(bytes, {
      filter: (f) => {
        if (!/^xl\/(worksheets\/[^/]+|sharedStrings|styles)\.xml$/.test(f.name)) return false;
        total += f.originalSize;
        return total <= MAX_DESCOMPACTADO;
      },
    });
  } catch {
    throw new Error("O arquivo não parece uma planilha do Excel.");
  }
  if (total > MAX_DESCOMPACTADO) throw new Error("Planilha grande demais.");
  // Alguns geradores gravam as tags com prefixo (<x:row>).
  const ler = (nome: string) => (arquivos[nome] ? strFromU8(arquivos[nome]).replace(/<(\/?)\w+:/g, "<$1") : "");
  const [aba] = Object.keys(arquivos)
    .filter((n) => n.startsWith("xl/worksheets/"))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  if (!aba) throw new Error("O arquivo não parece uma planilha do Excel.");
  const textos = [...ler("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textoDe(m[1]));
  const datas = estilosDeData(ler("xl/styles.xml"));

  const linhas: string[] = [];
  for (const [, attrsLinha, corpo] of ler(aba).matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const n = Number(atributo(attrsLinha, "r")) || linhas.length + 1;
    // Linha em branco pulada pelo Excel: mantém a numeração (com teto, para um número absurdo não estourar a memória).
    while (linhas.length < n - 1 && linhas.length < 20_000) linhas.push("");
    const celulas: string[] = [];
    for (const [, attrs, dentro = ""] of (corpo ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = atributo(attrs, "r");
      const j = ref ? coluna(ref) : celulas.length;
      if (j > 200) continue;
      const tipo = atributo(attrs, "t");
      const v = desescapar(/<v[^>]*>([\s\S]*?)<\/v>/.exec(dentro)?.[1] ?? "");
      let texto = v;
      if (tipo === "s") texto = textos[Number(v)] ?? "";
      else if (tipo === "inlineStr") texto = textoDe(dentro);
      else if ((!tipo || tipo === "n") && v !== "" && Number.isFinite(Number(v))) {
        const num = Number(v);
        texto = datas.has(Number(atributo(attrs, "s"))) && num > 0 && num < 2_958_466 ? dataDoExcel(num) : Number.isInteger(num) ? String(num) : num.toFixed(2).replace(".", ",");
      }
      while (celulas.length < j) celulas.push("");
      celulas[j] = `"${texto.replace(/\s*[\r\n]+\s*/g, " ").replace(/"/g, '""')}"`;
    }
    linhas.push(celulas.join(";"));
  }
  return linhas.join("\n");
}
