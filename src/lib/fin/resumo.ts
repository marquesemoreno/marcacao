/** Início do módulo Financeiro: o que pede atenção hoje (contas a pagar + caixa de entrada). */

const FECHADAS = new Set(["PAGO", "CONCILIADO", "CANCELADO"]);

type Soma = { quantidade: number; valorCentavos: number };
const vazio = (): Soma => ({ quantidade: 0, valorCentavos: 0 });
const somar = (s: Soma, v: number) => {
  s.quantidade += 1;
  s.valorCentavos += v;
};

/** "AAAA-MM-DD" + n dias, em UTC (sem fuso). */
function maisDias(ymd: string, n: number) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function resumoFinanceiro(
  titulos: { etapa: string; vencimento: string | null; valorCentavos: number }[],
  documentos: { status: string }[],
  hoje: string,
) {
  const aprovacao = vazio();
  const vencidas = vazio();
  const vencemHoje = vazio();
  const proximos3 = vazio();
  const proximos7 = vazio();
  const noMes = vazio();
  const emAberto = vazio();
  const limite3 = maisDias(hoje, 3);
  const limite7 = maisDias(hoje, 7);
  const mes = hoje.slice(0, 7);

  for (const t of titulos) {
    if (FECHADAS.has(t.etapa)) continue;
    somar(emAberto, t.valorCentavos);
    if (t.etapa === "AGUARDANDO_APROVACAO") somar(aprovacao, t.valorCentavos);
    const v = t.vencimento;
    if (!v) continue;
    if (v < hoje) somar(vencidas, t.valorCentavos);
    else if (v < limite7) {
      somar(proximos7, t.valorCentavos);
      if (v < limite3) somar(proximos3, t.valorCentavos);
      if (v === hoje) somar(vencemHoje, t.valorCentavos);
    }
    if (v.slice(0, 7) === mes) somar(noMes, t.valorCentavos);
  }

  let paraLancar = 0;
  let aguardandoInfo = 0;
  for (const d of documentos) {
    if (d.status === "RECEBIDO" || d.status === "LIDO") paraLancar += 1;
    else if (d.status === "PENDENTE_INFO") aguardandoInfo += 1;
  }

  return { caixa: { paraLancar, aguardandoInfo }, aprovacao, vencidas, vencemHoje, proximos3, proximos7, noMes, emAberto };
}
