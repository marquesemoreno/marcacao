import { PageHeader } from "@/components/clinic/page-header";
import { Badge } from "@/components/ui/badge";
import { KpiPill } from "@/components/clinic/report-hero";
import { getAffiliates } from "@/actions/affiliates";
import { AffiliateActionsCell } from "@/components/admin/affiliate-actions-cell";
import {
  formatCurrency,
  formatPhone,
  affiliateStatusLabels,
  affiliateStatusVariant,
  pixKeyTypeLabels,
} from "@/lib/format";
import { Users, Wallet, CheckCircle2 } from "lucide-react";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AdminAffiliatesPage() {
  const affiliates = await getAffiliates();

  const totalEarnedSum = affiliates.reduce((sum, a) => sum + a.totalEarned, 0);
  const totalAvailableSum = affiliates.reduce((sum, a) => sum + a.availableBalance, 0);

  return (
    <div className="soft-canvas h-full overflow-y-auto text-slate-900 dark:text-slate-100">
      <div className="mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-6 md:p-8">
        <PageHeader title="Marcadores" subtitle="Aprovação, contato, chave PIX e repasse de quem indica pacientes." search={false} />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <KpiPill icon={Users} value={String(affiliates.length)} label="Marcadores" hint="Cadastrados" />
          <KpiPill icon={CheckCircle2} value={formatCurrency(totalEarnedSum)} label="Comissão liberada" hint="Por atendimentos" />
          <KpiPill icon={Wallet} value={formatCurrency(totalAvailableSum)} label="Saldo a pagar" hint="Por PIX" />
        </div>

        {affiliates.length === 0 ? (
          <div className="glass-surface flex flex-col items-center gap-2 p-8 text-center">
            <Users className="size-6 text-slate-400" aria-hidden />
            <p className="text-sm text-slate-600 dark:text-slate-400">Nenhum marcador cadastrado ainda.</p>
          </div>
        ) : (
          <ul className="glass-surface divide-y divide-slate-100 dark:divide-slate-800">
            {affiliates.map((affiliate) => (
              <li
                key={affiliate.id}
                className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1fr)_20rem] xl:items-center"
              >
                <div className="min-w-0 space-y-1">
                  <p className="break-words font-semibold">{affiliate.name}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Código <span className="font-medium">{affiliate.code}</span> · {affiliate.city}
                  </p>
                  <Badge variant={affiliateStatusVariant[affiliate.status]}>{affiliateStatusLabels[affiliate.status]}</Badge>
                </div>
                <div className="min-w-0 space-y-1 text-sm">
                  <p className="tabular-nums">{formatPhone(affiliate.phone)}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">PIX ({pixKeyTypeLabels[affiliate.pixType]})</p>
                  <p className="break-all">{affiliate.pixKey}</p>
                </div>
                <div className="min-w-0 space-y-1">
                  <p className="text-xs text-slate-600 dark:text-slate-400">A pagar</p>
                  <p className="text-lg font-semibold leading-none tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatCurrency(affiliate.availableBalance)}
                  </p>
                  <p className="text-xs tabular-nums text-slate-600 dark:text-slate-400">
                    Liberada {formatCurrency(affiliate.totalEarned)} · paga {formatCurrency(affiliate.totalPaid)}
                  </p>
                </div>
                <AffiliateActionsCell
                  affiliateId={affiliate.id}
                  affiliateName={affiliate.name}
                  phone={affiliate.phone}
                  pixKey={affiliate.pixKey}
                  pixTypeLabel={pixKeyTypeLabels[affiliate.pixType]}
                  status={affiliate.status}
                  totalEarned={affiliate.totalEarned}
                  totalPaid={affiliate.totalPaid}
                  availableBalance={affiliate.availableBalance}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
