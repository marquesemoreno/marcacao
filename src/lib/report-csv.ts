/** CSV do /clinic/relatorio com o contexto no topo (crítica de Relatórios: o arquivo
 * exportado não dizia de qual período nem com quais filtros tinha sido gerado). */

export type ReportCsvContext = { clinic: string; periodLabel: string; filters: string[]; generatedAt: string };

/** Texto que começa com = + - @ (ou tab/retorno) vira fórmula ao abrir no Excel: ganha um
 * apóstrofo. Número ("-3", "-12,50", "4,5%") fica como está. Mesma regra de
 * fin/exportar-contador.ts (ideia do csv.mjs do ZapFlow OS, MIT © 2026 Matheus Mongarde). */
const cell = (v: string | number) => {
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?[\d.]+(,\d+)?%?$/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

export function buildReportCsv(ctx: ReportCsvContext, rows: [string, string | number][]): string {
  return [
    `${cell("Clínica")},${cell(ctx.clinic)}`,
    `${cell("Período")},${cell(ctx.periodLabel)}`,
    `${cell("Filtros")},${cell(ctx.filters.length > 0 ? ctx.filters.join("; ") : "Nenhum")}`,
    `${cell("Gerado em")},${cell(ctx.generatedAt)}`,
    "",
    `${cell("Métrica")},${cell("Valor")}`,
    ...rows.map(([label, value]) => `${cell(label)},${cell(value)}`),
  ].join("\n");
}

export function reportCsvFilename(clinic: string, period: string | number, now: Date): string {
  const slug = clinic
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `relatorio-${slug}-${/^\d+$/.test(String(period)) ? `${period}d` : period}-${now.toISOString().slice(0, 10)}.csv`;
}
