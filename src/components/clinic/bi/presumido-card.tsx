"use client";

import { useState } from "react";
import { formatBRL } from "@/lib/fin/money";
import { ATIVIDADES_PRESUMIDO, presumidoTrimestre, type AtividadePresumido } from "@/lib/fin/presumido";
import { biCard as card } from "./shared";

const campo = "h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";

/** DRE › IRPJ e CSLL do trimestre pelo Lucro Presumido (estimativa, com a LC 224/2025). */
export function PresumidoCard({ ano, trimestre, ateMes, receitaCentavos, regime }: { ano: number; trimestre: 1 | 2 | 3 | 4; ateMes: string; receitaCentavos: number; regime: string | null }) {
  // shortcut: a atividade não é salva (escolha da tela); salvar por entidade quando o BPO pedir.
  const [atividade, setAtividade] = useState<AtividadePresumido>("SERVICOS");
  const r = presumidoTrimestre({ ano, trimestre, atividade, receitaCentavos });
  const linhas: [string, number][] = [
    [`Base do IRPJ`, r.baseIrpj],
    [`IRPJ (15% + 10% acima de R$ 60 mil)`, r.irpj],
    [`Base da CSLL`, r.baseCsll],
    [`CSLL (9%)`, r.csll],
  ];
  return (
    <section className={card} aria-labelledby="presumido-titulo">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="presumido-titulo" className="font-semibold">
            IRPJ e CSLL do {trimestre}º trimestre pelo Lucro Presumido
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {regime === "PRESUMIDO" ? "Estimativa" : "Simulação"} sobre a receita bruta de {`até ${ateMes}`}: {formatBRL(receitaCentavos)}. Quem fecha o valor da guia é o contador.
          </p>
        </div>
        <label className="text-xs text-slate-600 dark:text-slate-300">
          Atividade
          <select value={atividade} onChange={(e) => setAtividade(e.target.value as AtividadePresumido)} className={`${campo} ml-2`}>
            {Object.entries(ATIVIDADES_PRESUMIDO).map(([k, a]) => (
              <option key={k} value={k}>
                {a.rotulo}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="mt-3 text-2xl font-semibold tabular-nums" data-valor>
        {formatBRL(r.total)}
      </p>
      <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm" data-valor>
        {linhas.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-slate-600 dark:text-slate-400">{k}</dt>
            <dd className="text-right tabular-nums">{formatBRL(v)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-slate-600 dark:text-slate-400">
        {r.excessoCentavos > 0 && (r.sobeIrpj || r.sobeCsll)
          ? `A receita passou ${formatBRL(r.excessoCentavos)} do limite de R$ 1,25 mi do trimestre; nessa parte a presunção é 10% maior (LC 224/2025), o que soma ${formatBRL(r.acrescimoLc224)} ao imposto.${r.sobeCsll ? "" : " Na CSLL o aumento só vale a partir do 2º trimestre de 2026."}`
          : "Abaixo de R$ 1,25 mi no trimestre: a presunção normal vale para toda a receita."}{" "}
        Não inclui receita financeira, que entra inteira na base.
      </p>
    </section>
  );
}
