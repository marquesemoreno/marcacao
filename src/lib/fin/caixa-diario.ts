/** Caixa dia a dia (Fatia 4e): o que entrou e saiu em cada dia, pelos movimentos de banco do
 * Conecta. Transferência entre contas não entra. Valores com sinal (entrada +, saída −). */

export type MovDia = { data: string; tipo: string; valorCentavos: number };
export type Dia = { data: string; diaSemana: number; entrouCentavos: number; saiuCentavos: number; saldoCentavos: number; acumuladoCentavos: number };
export type MediaDiaSemana = { diaSemana: number; dias: number; entrouMedioCentavos: number; saiuMedioCentavos: number };

const diaSemana = (data: string) => new Date(`${data}T12:00:00Z`).getUTCDay();

/** `de`/`ate` ("AAAA-MM-DD") dão os dias do calendário usados na média por dia da semana. */
export function caixaDiario(movs: MovDia[], de: string, ate: string): { dias: Dia[]; porDiaSemana: MediaDiaSemana[] } {
  const porData = new Map<string, { entrou: number; saiu: number }>();
  for (const m of movs) {
    if (m.tipo === "TRANSFERENCIA" || m.valorCentavos === 0) continue;
    const d = porData.get(m.data) ?? { entrou: 0, saiu: 0 };
    if (m.valorCentavos > 0) d.entrou += m.valorCentavos;
    else d.saiu -= m.valorCentavos;
    porData.set(m.data, d);
  }
  let acumulado = 0;
  const dias = [...porData.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([data, d]) => {
      acumulado += d.entrou - d.saiu;
      return { data, diaSemana: diaSemana(data), entrouCentavos: d.entrou, saiuCentavos: d.saiu, saldoCentavos: d.entrou - d.saiu, acumuladoCentavos: acumulado };
    });

  const soma = Array.from({ length: 7 }, (_, i) => ({ diaSemana: i, dias: 0, entrou: 0, saiu: 0 }));
  for (let t = Date.parse(`${de}T12:00:00Z`), fim = Date.parse(`${ate}T12:00:00Z`); t <= fim; t += 86_400_000) soma[new Date(t).getUTCDay()].dias++;
  for (const d of dias) {
    soma[d.diaSemana].entrou += d.entrouCentavos;
    soma[d.diaSemana].saiu += d.saiuCentavos;
  }
  const porDiaSemana = soma.map((s) => ({
    diaSemana: s.diaSemana,
    dias: s.dias,
    entrouMedioCentavos: s.dias ? Math.round(s.entrou / s.dias) : 0,
    saiuMedioCentavos: s.dias ? Math.round(s.saiu / s.dias) : 0,
  }));
  return { dias, porDiaSemana };
}
