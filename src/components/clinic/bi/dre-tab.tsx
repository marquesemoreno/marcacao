import { Suspense } from "react";
import { getOwnerDre, getReceitaTrimestre } from "@/actions/fin-dre";
import { PresumidoCard } from "./presumido-card";
import { formatCurrency } from "@/lib/format";
import type { Dre, DreSection } from "@/lib/fin/dre";
import Link from "next/link";
import { AccountMappingEditor } from "./account-mapping-editor";
import { LancarFaltantesDre } from "./contas-obrigatorias";
import { MetasDre } from "./metas-dre";
import type { Indicadores } from "@/lib/fin/indicadores";
import { leituraContabil, leituraGerencial, type Degrau } from "@/lib/fin/dre-leituras";
import { DreCompareView } from "./dre-compare-view";
import { CurvaAbcView } from "./curva-abc-view";
import { BridgeProblem, MonthPicker, basePathOf, biCard as card, monthLabel, type FinScope } from "./shared";

const brl = (centavos: number) => formatCurrency(centavos / 100);
const pct = (centavos: number, base: number) => (base > 0 ? `${((centavos / base) * 100).toFixed(1).replace(".", ",")}%` : "—");
const tone = (centavos: number) => (centavos < 0 ? "text-rose-700 dark:text-rose-400" : "");

/** Relatórios › DRE: resultado do mês pelo plano de contas padrão (modelo Sinergia), a partir
 * do plano de contas do sistema da clínica classificado pela gestão. Só leitura do ERP. */
export async function DreTab({ month, meses, abc, scope, arbitrado = false }: { month?: string; meses?: string; abc?: string; scope?: FinScope; arbitrado?: boolean }) {
  const basePath = basePathOf(scope);
  if (abc) return <CurvaAbcView month={month} periodo={abc} scope={scope} modeSwitch={<ModeSwitch modo="abc" month={month} basePath={basePath} />} />;
  if (meses) return <DreCompareView month={month} meses={meses} scope={scope} modeSwitch={<ModeSwitch modo="comparar" month={month} basePath={basePath} />} />;
  const data = await getOwnerDre(month ?? "", scope?.entidadeId, arbitrado);
  const head = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">DRE — {monthLabel(data.month)}</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Resultado pelo plano de contas padrão. Fonte: plano de contas do sistema da clínica, títulos emitidos no mês.
        </p>
        <ModeSwitch modo="mes" month={data.month} basePath={basePath} />
      </div>
      <MonthPicker aba="dre" month={data.month} basePath={basePath} />
    </div>
  );

  if (!data.ok) {
    return (
      <div className="space-y-5">
        {head}
        {data.reason === "migration" ? (
          <section className={card}>
            <h3 className="font-semibold">DRE</h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              A DRE aparece depois que a atualização do banco do módulo financeiro for aplicada.
            </p>
          </section>
        ) : (
          <BridgeProblem title="DRE" reason={data.reason} />
        )}
      </div>
    );
  }

  const { dre, contas, descartadas, conecta } = data;
  const pendentes = dre.naoClassificado.contas;
  return (
    <div className="space-y-5">
      {head}
      {pendentes.length > 0 && (
        <p role="status" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          {pendentes.length} conta(s) do sistema ainda sem classificação, somando {brl(Math.abs(dre.naoClassificado.centavos))}. O resultado abaixo
          não inclui essas contas. <a href="#classificar" className="font-semibold underline">Classificar agora</a>
        </p>
      )}
      {data.obrigatorias && (
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-sky-50 px-4 py-3 text-sm text-sky-900 dark:bg-sky-950/40 dark:text-sky-200">
          {data.arbitrado ? (
            <span>
              <strong>DRE arbitrada:</strong> inclui {brl(data.obrigatorias.totalCentavos)} de contas obrigatórias ainda fora do resultado, pelo valor médio (
              {data.obrigatorias.faltantes.map((f) => (f.emAprovacao ? `${f.nome}, em aprovação` : f.nome)).join("; ")}).
            </span>
          ) : (
            <span>
              Fora do resultado deste mês: {data.obrigatorias.faltantes.map((f) => `${f.nome} (${brl(f.valorCentavos)}${f.emAprovacao ? ", em aprovação" : ", não lançada"})`).join("; ")}. O resultado abaixo está sem elas.
            </span>
          )}
          <Link href={`${basePath}?aba=dre&mes=${data.month}${data.arbitrado ? "" : "&arbitrado=1"}`} className="font-semibold underline">
            {data.arbitrado ? "Ver só o lançado" : "Ver DRE arbitrada"}
          </Link>
          {data.obrigatorias.lancaveis > 0 && <LancarFaltantesDre mes={data.month} entidadeId={scope?.entidadeId} />}
        </div>
      )}
      {data.parecer.length > 0 && (
        <section className={`${card} border-l-4 border-l-slate-400`} aria-labelledby="parecer-titulo">
          <h3 id="parecer-titulo" className="text-sm font-semibold">
            Palavra do analista
          </h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700 dark:text-slate-300" data-valor>
            {data.parecer.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-slate-400">Escrito a partir dos números desta tela e do mês anterior; confira antes de mandar ao cliente.</p>
        </section>
      )}
      <IndicadoresMes atual={data.indicadores.atual} anterior={data.indicadores.anterior} anteriorMes={data.indicadores.anteriorMes} />
      <DreTable dre={dre} />
      <DuasLeituras dre={dre} />
      <MetasDre dados={data.metas} mes={data.month} entidadeId={scope?.entidadeId} plano={data.plano.map((c) => ({ codigo: c.codigo, nome: c.nome }))} />
      <Suspense fallback={null}>
        <PresumidoTrimestre month={data.month} entidadeId={scope?.entidadeId} />
      </Suspense>
      {(conecta.lancadoCentavos > 0 || conecta.previstoCentavos > 0) && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {conecta.lancadoCentavos > 0 && <>Inclui {brl(conecta.lancadoCentavos)} de contas lançadas no Conecta com competência neste mês, pagas ou não. </>}
          {conecta.previstoCentavos > 0 && (
            <>Previsto, ainda não aprovado (fora do total): {brl(conecta.previstoCentavos)}. </>
          )}
          <Link href={`${basePath}?aba=pagar`} className="font-medium underline">
            Ver contas a pagar
          </Link>
        </p>
      )}
      <section className={card} aria-labelledby="classificar">
        <h3 id="classificar" className="font-semibold">
          Classificar contas
        </h3>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Ligue cada conta do plano de contas da clínica a uma conta do plano padrão. Feito uma vez, vale para todos os meses.
          {descartadas > 0 && ` ${descartadas} linha(s) com dado inválido ficaram de fora.`}
        </p>
        <div className="mt-4">
          {contas.length === 0 ? <p className="text-sm text-slate-500">Nenhum lançamento no mês.</p> : <AccountMappingEditor contas={contas} plano={data.plano} entidadeId={scope?.entidadeId} />}
        </div>
      </section>
    </div>
  );
}

async function PresumidoTrimestre({ month, entidadeId }: { month: string; entidadeId?: string }) {
  const t = await getReceitaTrimestre(month, entidadeId).catch(() => null);
  if (!t || t.receitaCentavos <= 0) return null;
  return <PresumidoCard ano={t.ano} trimestre={t.trimestre} ateMes={monthLabel(month)} receitaCentavos={t.receitaCentavos} regime={t.regime} />;
}

function DreTable({ dre }: { dre: Dre }) {
  const base = dre.subtotais.receitaBruta;
  const section = (codigo: string) => dre.secoes.find((s) => s.codigo === codigo);
  const Subtotal = ({ label, centavos }: { label: string; centavos: number }) => (
    <tr className="border-t-2 border-slate-200 font-semibold dark:border-slate-700">
      <th scope="row" className="py-2 text-left">
        = {label}
      </th>
      <td className={`py-2 text-right tabular-nums ${tone(centavos)}`}>{brl(centavos)}</td>
      <td className="py-2 text-right tabular-nums text-slate-500">{pct(centavos, base)}</td>
    </tr>
  );
  const Section = ({ s }: { s?: DreSection }) =>
    s ? (
      <>
        <tr>
          <th scope="row" className="pt-3 pb-1 text-left font-medium">
            {s.codigo} {s.nome}
          </th>
          <td className={`pt-3 pb-1 text-right font-medium tabular-nums ${tone(s.centavos)}`}>{brl(s.centavos)}</td>
          <td className="pt-3 pb-1 text-right tabular-nums text-slate-500">{pct(s.centavos, base)}</td>
        </tr>
        {s.linhas.length > 1 &&
          s.linhas
            .filter((l) => l.centavos !== 0)
            .map((l) => (
              <tr key={l.codigo} className="text-slate-600 dark:text-slate-400">
                <th scope="row" className="py-0.5 pl-4 text-left font-normal">
                  {l.codigo} {l.nome}
                </th>
                <td className={`py-0.5 text-right tabular-nums ${tone(l.centavos)}`}>{brl(l.centavos)}</td>
                <td className="py-0.5 text-right tabular-nums">{pct(l.centavos, base)}</td>
              </tr>
            ))}
      </>
    ) : null;

  return (
    <section className={card} aria-label="Demonstração do resultado">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[480px] text-sm">
          <thead>
            <tr className="text-left text-xs text-slate-500">
              <th scope="col" className="pb-2 font-medium">Conta</th>
              <th scope="col" className="pb-2 text-right font-medium">Valor</th>
              <th scope="col" className="pb-2 text-right font-medium">% da receita</th>
            </tr>
          </thead>
          <tbody>
            <Section s={section("1")} />
            <Section s={section("2")} />
            <Subtotal label="Receita líquida" centavos={dre.subtotais.receitaLiquida} />
            <Section s={section("3")} />
            <Subtotal label="Margem de contribuição" centavos={dre.subtotais.margemContribuicao} />
            <Section s={section("4")} />
            <Subtotal label="EBITDA" centavos={dre.subtotais.ebitda} />
            <Section s={section("5")} />
            <Section s={section("6")} />
            <Subtotal label="Resultado líquido" centavos={dre.subtotais.resultadoLiquido} />
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-slate-400">
        Fora do resultado: não operacional {brl(dre.foraDaDre.naoOperacionalCentavos)} (investimentos, empréstimos, lucros, aportes) ·
        transferências {brl(dre.foraDaDre.transferenciasCentavos)}. O mês vem da emissão do título, que pode não ser a competência exata.
      </p>
    </section>
  );
}

/** Fatia 4d: quatro números do mês, cada um com o mês anterior embaixo. */
function IndicadoresMes({ atual, anterior, anteriorMes }: { atual: Indicadores; anterior: Indicadores | null; anteriorMes: string }) {
  const p = (bp: number | null) => (bp === null ? "—" : `${(bp / 100).toFixed(1).replace(".", ",")}%`);
  const itens: { rotulo: string; dica: string; valor: (i: Indicadores) => string }[] = [
    { rotulo: "Lucro do dono", dica: "Resultado + pró-labore", valor: (i) => brl(i.lucroDonoCentavos) },
    { rotulo: "Custo com gente", dica: "Repasse médico + pessoal, sobre a receita", valor: (i) => p(i.custoGenteBp) },
    { rotulo: "Custo direto", dica: "Custos diretos sobre a receita", valor: (i) => p(i.custoDiretoBp) },
    { rotulo: "Margem EBITDA", dica: "Antes de juros e impostos sobre o lucro", valor: (i) => p(i.margemEbitdaBp) },
  ];
  return (
    <section className={card} aria-labelledby="indicadores-mes">
      <h3 id="indicadores-mes" className="font-semibold">
        Indicadores do mês
      </h3>
      <dl className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {itens.map((it) => (
          <div key={it.rotulo}>
            <dt className="text-xs text-slate-500 dark:text-slate-400">
              {it.rotulo}
            </dt>
            <dd className="text-xl font-semibold tabular-nums" data-valor>
              {it.valor(atual)}
            </dd>
            <dd className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
              {monthLabel(anteriorMes)}: {anterior ? it.valor(anterior) : "—"}
            </dd>
            <dd className="text-xs text-slate-400">{it.dica}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Gerencial (margem de contribuição) × contábil BR, lado a lado: mesmo resultado, escadas diferentes. */
function DuasLeituras({ dre }: { dre: Dre }) {
  const Escada = ({ titulo, texto, degraus }: { titulo: string; texto: string; degraus: Degrau[] }) => (
    <div>
      <h4 className="text-sm font-semibold">{titulo}</h4>
      <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">{texto}</p>
      <table className="w-full text-sm">
        <tbody>
          {degraus.map((d) => (
            <tr key={d.rotulo} className={d.subtotal ? "border-t border-slate-200 font-semibold dark:border-slate-700" : "text-slate-600 dark:text-slate-400"}>
              <th scope="row" className={`py-1 text-left ${d.subtotal ? "" : "font-normal"}`}>
                {d.subtotal ? `= ${d.rotulo}` : d.rotulo}
              </th>
              <td className={`py-1 text-right tabular-nums ${tone(d.centavos)}`}>{brl(d.centavos)}</td>
              <td className="w-16 py-1 text-right tabular-nums text-slate-500">{pct(d.centavos, dre.subtotais.receitaBruta)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <section className={card} aria-labelledby="duas-leituras">
      <h3 id="duas-leituras" className="font-semibold">
        Duas leituras do mesmo mês
      </h3>
      <div className="mt-3 grid gap-6 lg:grid-cols-2">
        <Escada titulo="Gerencial" texto="Para decidir: o que varia com o atendimento × o que custa manter a porta aberta." degraus={leituraGerencial(dre.secoes)} />
        <Escada titulo="Contábil" texto="Como o contador e o banco leem: receita líquida, lucro bruto, EBITDA e LAIR." degraus={leituraContabil(dre.secoes)} />
      </div>
    </section>
  );
}

/** Alterna entre a DRE de um mês e a comparação de vários meses (mantém o mês escolhido). */
function ModeSwitch({ modo, month, basePath }: { modo: "mes" | "comparar" | "abc"; month?: string; basePath: string }) {
  const mes = month ? `&mes=${month}` : "";
  const item = (ativo: boolean) =>
    `rounded-md px-3 py-1 text-xs font-medium ${ativo ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"}`;
  return (
    <nav aria-label="Modo da DRE" className="flex gap-1 pt-1">
      <Link href={`${basePath}?aba=dre${mes}`} className={item(modo === "mes")} aria-current={modo === "mes" ? "page" : undefined}>
        Um mês
      </Link>
      <Link href={`${basePath}?aba=dre${mes}&meses=6`} className={item(modo === "comparar")} aria-current={modo === "comparar" ? "page" : undefined}>
        Comparar meses
      </Link>
      <Link href={`${basePath}?aba=dre${mes}&abc=3`} className={item(modo === "abc")} aria-current={modo === "abc" ? "page" : undefined}>
        Curva ABC
      </Link>
    </nav>
  );
}
