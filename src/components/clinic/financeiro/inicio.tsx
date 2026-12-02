import Link from "next/link";
import { AlertTriangle, ArrowRight, CalendarClock, CheckCheck, ClipboardList, HelpCircle, Inbox, Landmark, LineChart, Wallet } from "lucide-react";
import { formatBRL } from "@/lib/fin/money";
import { FIN_BASE } from "./secoes";

type Soma = { quantidade: number; valorCentavos: number };
type Resumo = {
  caixa: { paraLancar: number; aguardandoInfo: number };
  aprovacao: Soma;
  vencidas: Soma;
  vencemHoje?: Soma;
  proximos3?: Soma;
  proximos7: Soma;
  noMes: Soma;
  emAberto: Soma;
  semEscritorio: boolean;
  espera?: { quantidade: number; valorCentavos: number; maisAntigoDias: number | null };
  obrigatorias?: { faltam: number; atrasadas: number; valorCentavos: number; nomes: string[] } | null;
};

const contas = (n: number) => (n === 1 ? "1 conta" : `${n} contas`);

function Cartao({
  href,
  icon: Icon,
  titulo,
  valor,
  detalhe,
  alerta,
}: {
  href: string;
  icon: typeof Inbox;
  titulo: string;
  valor: string;
  detalhe: string;
  alerta?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`glass-surface group flex flex-col gap-3 p-5 transition-shadow hover:shadow-md ${alerta ? "ring-1 ring-rose-300 dark:ring-rose-500/40" : ""}`}
    >
      <span className="flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300">
        <Icon className={`h-4 w-4 ${alerta ? "text-rose-600 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-400"}`} aria-hidden />
        {titulo}
      </span>
      <span className={`text-2xl font-semibold tabular-nums ${alerta ? "text-rose-700 dark:text-rose-300" : ""}`}>{valor}</span>
      <span className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        {detalhe}
        <ArrowRight className="h-3.5 w-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
      </span>
    </Link>
  );
}

/** Início do Financeiro: o que pede atenção agora, cada número leva à tela onde se resolve. */
export function FinanceiroInicio({ resumo }: { resumo: Resumo | null }) {
  if (!resumo)
    return (
      <section className="glass-surface p-5">
        <p className="text-sm text-slate-600 dark:text-slate-400">O resumo aparece depois que a atualização do banco do financeiro for aplicada.</p>
      </section>
    );
  const { caixa, aprovacao, vencidas, proximos7, noMes, emAberto } = resumo;
  const docs = caixa.paraLancar + caixa.aguardandoInfo;
  return (
    <div className="space-y-6">
      <section aria-labelledby="fin-atencao" className="space-y-3">
        <h2 id="fin-atencao" className="text-base font-semibold">
          Precisa de atenção
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Cartao
            href={`${FIN_BASE}?aba=caixa`}
            icon={Inbox}
            titulo="Caixa de entrada"
            valor={docs === 1 ? "1 documento" : `${docs} documentos`}
            detalhe={docs ? `${caixa.paraLancar} para lançar · ${caixa.aguardandoInfo} esperando informação` : "Nada esperando. Mande boletos e notas por aqui."}
          />
          <Cartao
            href={`${FIN_BASE}/aprovar`}
            icon={CheckCheck}
            titulo="Aguardando aprovação"
            valor={formatBRL(aprovacao.valorCentavos)}
            detalhe={aprovacao.quantidade ? contas(aprovacao.quantidade) : resumo.semEscritorio ? "Sem escritório: a gestão lança e já aprova." : "Nenhuma conta esperando você."}
          />
          <Cartao
            href={`${FIN_BASE}?aba=pagar`}
            icon={AlertTriangle}
            titulo="Vencidas sem pagamento"
            valor={formatBRL(vencidas.valorCentavos)}
            detalhe={vencidas.quantidade ? `${contas(vencidas.quantidade)} — confira se já foram pagas` : "Nenhuma conta vencida."}
            alerta={vencidas.quantidade > 0}
          />
          {resumo.espera && resumo.espera.quantidade > 0 && (
            <Cartao
              href={`${FIN_BASE}?aba=conciliacao`}
              icon={HelpCircle}
              titulo="Banco a identificar"
              valor={formatBRL(resumo.espera.valorCentavos)}
              detalhe={`${resumo.espera.quantidade === 1 ? "1 valor" : `${resumo.espera.quantidade} valores`} do extrato sem dono${resumo.espera.maisAntigoDias ? `, o mais antigo há ${resumo.espera.maisAntigoDias} dias` : ""}`}
              alerta
            />
          )}
          {resumo.obrigatorias && resumo.obrigatorias.faltam > 0 && (
            <Cartao
              href={`${FIN_BASE}?aba=cadastros#obrigatorias`}
              icon={ClipboardList}
              titulo="Faltou lançar este mês"
              valor={formatBRL(resumo.obrigatorias.valorCentavos)}
              detalhe={`${resumo.obrigatorias.nomes.slice(0, 3).join(", ")}${resumo.obrigatorias.faltam > 3 ? ` e mais ${resumo.obrigatorias.faltam - 3}` : ""}${resumo.obrigatorias.atrasadas ? ` · ${resumo.obrigatorias.atrasadas} já passou do vencimento` : ""} (valor médio)`}
              alerta={resumo.obrigatorias.atrasadas > 0}
            />
          )}
        </div>
      </section>

      <section aria-labelledby="fin-pagar" className="space-y-3">
        <h2 id="fin-pagar" className="text-base font-semibold">
          A pagar
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {resumo.vencemHoje && (
            <Cartao
              href={`${FIN_BASE}?aba=pagar`}
              icon={CalendarClock}
              titulo="Vencem hoje"
              valor={formatBRL(resumo.vencemHoje.valorCentavos)}
              detalhe={resumo.vencemHoje.quantidade ? contas(resumo.vencemHoje.quantidade) : "Nada vence hoje."}
              alerta={resumo.vencemHoje.quantidade > 0}
            />
          )}
          {resumo.proximos3 && <Cartao href={`${FIN_BASE}?aba=pagar`} icon={CalendarClock} titulo="Em até 3 dias" valor={formatBRL(resumo.proximos3.valorCentavos)} detalhe={`${contas(resumo.proximos3.quantidade)}, contando hoje`} />}
          <Cartao href={`${FIN_BASE}?aba=pagar`} icon={CalendarClock} titulo="Em até 7 dias" valor={formatBRL(proximos7.valorCentavos)} detalhe={`${contas(proximos7.quantidade)}, contando hoje`} />
          <Cartao href={`${FIN_BASE}?aba=pagar`} icon={Wallet} titulo="Vencimento neste mês" valor={formatBRL(noMes.valorCentavos)} detalhe={contas(noMes.quantidade)} />
          <Cartao href={`${FIN_BASE}?aba=pagar`} icon={Wallet} titulo="Total em aberto" valor={formatBRL(emAberto.valorCentavos)} detalhe={`${contas(emAberto.quantidade)}, de rascunho a agendada`} />
        </div>
      </section>

      <section aria-labelledby="fin-ver" className="space-y-3">
        <h2 id="fin-ver" className="text-base font-semibold">
          Ver resultados
        </h2>
        <div className="flex flex-wrap gap-2">
          <Link href={`${FIN_BASE}?aba=fluxo`} className="glass-surface !rounded-full inline-flex items-center gap-2 px-4 py-2 text-sm font-medium hover:shadow-md">
            <Landmark className="h-4 w-4 text-emerald-700 dark:text-emerald-400" aria-hidden /> Fluxo de caixa do mês
          </Link>
          <Link href={`${FIN_BASE}?aba=dre`} className="glass-surface !rounded-full inline-flex items-center gap-2 px-4 py-2 text-sm font-medium hover:shadow-md">
            <LineChart className="h-4 w-4 text-emerald-700 dark:text-emerald-400" aria-hidden /> DRE do mês
          </Link>
        </div>
      </section>
    </div>
  );
}
