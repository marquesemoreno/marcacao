"use client";

import { errorMessage } from "@/lib/error-message";
import type { clinicSetupChecklist } from "@/lib/clinic-setup";
import { ClinicSetupChecklist } from "@/components/admin/clinic-setup-checklist";
import { useState } from "react";
import { Building2, Search, MapPin, Phone, Percent, Save, Store, MessagesSquare } from "lucide-react";
import { WhatsAppIcon } from "@/components/icons/whatsapp-icon";
import { updateClinicCommission, toggleClinicActive, toggleClinicMarketplaceListing } from "@/actions/admin";
import { PageHeader } from "@/components/clinic/page-header";
import { CreateClinicModal } from "./create-clinic-modal";
import { ViewProceduresModal } from "./view-procedures-modal";
import { WhatsappInstanceModal } from "./whatsapp-instance-modal";
import { GlobalWebhookButton } from "./global-webhook-button";
import { HospitalIntegrationModal } from "./hospital-integration-modal";
import { InstagramAccountModal } from "./instagram-account-modal";
import { AiAttendantModal } from "./ai-attendant-modal";
import { ClinicKnowledgeModal } from "./clinic-knowledge-modal";
import { ClinicAttendantsModal } from "./clinic-attendants-modal";
import { WelcomeMessageModal } from "./welcome-message-modal";
import { toast } from "sonner";

export type ClinicItem = {
  id: string;
  name: string;
  tradeName: string;
  cnpj: string;
  phone: string | null;
  whatsapp: string | null;
  address: string;
  neighborhood: string;
  city: string;
  active: boolean;
  listedInMarketplace: boolean;
  welcomeMessageEnabled: boolean;
  welcomeMessageText: string | null;
  commissionRate: number;
  _count?: {
    clinicProcedures: number;
    users: number;
  };
  setup?: ReturnType<typeof clinicSetupChecklist>;
};

function getInitials(name: string): string {
  const parts = name.trim().split(" ");
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

/** `marketplace`: mostra "No site / Só CRM" e a taxa de comissão do marketplace — escondidos
 * desde dez/2026, quando o site virou vitrine SaaS (ver isMarketplaceEnabled). */
export function ClinicsManagement({ clinics: initialClinics, marketplace = false }: { clinics: ClinicItem[]; marketplace?: boolean }) {
  const [clinics, setClinics] = useState<ClinicItem[]>(initialClinics);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "paused">("all");
  const [editingRates, setEditingRates] = useState<Record<string, number>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const activeCount = clinics.filter((c) => c.active).length;
  const pausedCount = clinics.filter((c) => !c.active).length;

  const filteredClinics = clinics.filter((clinic) => {
    const matchesStatus =
      statusFilter === "all" ? true : statusFilter === "active" ? clinic.active : !clinic.active;

    const term = search.toLowerCase().trim();
    const matchesSearch =
      !term ||
      clinic.tradeName.toLowerCase().includes(term) ||
      clinic.name.toLowerCase().includes(term) ||
      clinic.cnpj.includes(term) ||
      clinic.neighborhood.toLowerCase().includes(term) ||
      clinic.city.toLowerCase().includes(term);

    return matchesStatus && matchesSearch;
  });

  async function handleToggleActive(clinicId: string, currentActive: boolean) {
    const nextState = !currentActive;
    setClinics((prev) => prev.map((c) => (c.id === clinicId ? { ...c, active: nextState } : c)));
    try {
      await toggleClinicActive(clinicId, nextState);
      toast.success(nextState ? "Clínica ativada na rede!" : "Clínica pausada temporariamente.");
    } catch (error) {
      setClinics((prev) => prev.map((c) => (c.id === clinicId ? { ...c, active: currentActive } : c)));
      toast.error(errorMessage(error, "Erro ao alterar status da clínica."));
    }
  }

  async function handleToggleMarketplaceListing(clinicId: string, currentlyListed: boolean) {
    const nextState = !currentlyListed;
    setClinics((prev) => prev.map((c) => (c.id === clinicId ? { ...c, listedInMarketplace: nextState } : c)));
    try {
      await toggleClinicMarketplaceListing(clinicId, nextState);
      toast.success(
        nextState
          ? "Clínica volta a aparecer no site (busca, home, /clinicas)."
          : "Clínica escondida do site — continua usando o chat/CRM normalmente."
      );
    } catch (error) {
      setClinics((prev) => prev.map((c) => (c.id === clinicId ? { ...c, listedInMarketplace: currentlyListed } : c)));
      toast.error(errorMessage(error, "Erro ao alterar a visibilidade da clínica no marketplace."));
    }
  }

  async function handleSaveCommission(clinicId: string) {
    const rateToSave = editingRates[clinicId];
    if (rateToSave === undefined) return;

    setSavingId(clinicId);
    try {
      const res = await updateClinicCommission(clinicId, rateToSave);
      setClinics((prev) => prev.map((c) => (c.id === clinicId ? { ...c, commissionRate: rateToSave } : c)));
      toast.success(res.message);
    } catch (error) {
      toast.error(errorMessage(error, "Erro ao atualizar taxa de comissão."));
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="soft-canvas h-full overflow-y-auto text-slate-900 dark:text-slate-100">
      <div className="mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-6 md:p-8">
      <PageHeader
        title="Clínicas"
        subtitle="Cadastro, conexões e equipe de cada clínica"
        search={false}
        actions={
          <>
            <GlobalWebhookButton />
            <CreateClinicModal />
          </>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div role="group" aria-label="Situação" className="glass-surface flex w-fit max-w-full items-center gap-1 overflow-x-auto !rounded-full p-1 [scrollbar-width:none]">
          {(
            [
              ["all", "Todas", clinics.length],
              ["active", "Ativas", activeCount],
              ["paused", "Pausadas", pausedCount],
            ] as const
          ).map(([value, label, count]) => (
            <button
              key={value}
              type="button"
              aria-pressed={statusFilter === value}
              onClick={() => setStatusFilter(value)}
              className={`h-8 shrink-0 rounded-full px-3.5 text-sm font-medium transition-colors ${
                statusFilter === value
                  ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
              }`}
            >
              {label} <span className="tabular-nums">{count}</span>
            </button>
          ))}
        </div>

        <div className="relative sm:w-72">
          <label htmlFor="clinics-search" className="sr-only">
            Buscar clínica, CNPJ ou bairro
          </label>
          <Search className="absolute left-3.5 top-2.5 size-4 text-slate-500 dark:text-slate-400" aria-hidden />
          <input
            id="clinics-search"
            type="search"
            placeholder="Buscar clínica, CNPJ ou bairro"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="glass-surface h-9 w-full !rounded-full pl-10 pr-4 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {filteredClinics.length === 0 ? (
          <div className="glass-surface col-span-full flex flex-col items-center gap-2 p-12 text-center">
            <Building2 className="size-8 text-slate-400" aria-hidden strokeWidth={1.5} />
            <p className="text-sm font-semibold">Nenhuma clínica encontrada</p>
            <p className="text-sm text-slate-600 dark:text-slate-400">Mude a busca ou o filtro de situação.</p>
          </div>
        ) : (
          filteredClinics.map((clinic) => {
            const initials = getInitials(clinic.tradeName);
            const currentRate = editingRates[clinic.id] ?? clinic.commissionRate;
            const isChanged = editingRates[clinic.id] !== undefined && editingRates[clinic.id] !== clinic.commissionRate;
            const cleanPhone = clinic.whatsapp ? clinic.whatsapp.replace(/\D/g, "") : null;
            const whatsappUrl = cleanPhone ? `https://wa.me/55${cleanPhone}` : null;

            return (
              <div
                key={clinic.id}
                className="glass-surface flex flex-col gap-4 p-5"
              >
                {/* TOPO DO CARD: AVATAR, NOME E STATUS */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="grid size-10 shrink-0 place-items-center rounded-full bg-emerald-700 text-sm font-semibold text-white">
                      {initials}
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-base font-semibold">
                        {clinic.tradeName}
                      </h2>
                      <p className="line-clamp-1 text-xs text-slate-600 dark:text-slate-400">
                        {clinic.name}
                      </p>
                    </div>
                  </div>

                  {/* TOGGLE / BADGE STATUS */}
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={clinic.active}
                      onClick={() => handleToggleActive(clinic.id, clinic.active)}
                      className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors flex items-center gap-1.5 border ${
                        clinic.active
                          ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:bg-slate-200"
                      }`}
                      title="Clique para alternar o status operacional da clínica na rede"
                    >
                      {clinic.active ? (
                        <>
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          <span>Ativa</span>
                        </>
                      ) : (
                        <>
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                          <span>Pausada</span>
                        </>
                      )}
                    </button>

                    {marketplace && (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={clinic.listedInMarketplace}
                      onClick={() => handleToggleMarketplaceListing(clinic.id, clinic.listedInMarketplace)}
                      className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors flex items-center gap-1.5 border ${
                        clinic.listedInMarketplace
                          ? "bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800 hover:bg-sky-100"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-200"
                      }`}
                      title="Clique para alternar se a clínica aparece no site (busca, home, /clinicas) — o chat/CRM continua funcionando dos dois jeitos"
                    >
                      {clinic.listedInMarketplace ? (
                        <>
                          <Store className="w-3 h-3" />
                          <span>No site</span>
                        </>
                      ) : (
                        <>
                          <MessagesSquare className="w-3 h-3" />
                          <span>Só CRM</span>
                        </>
                      )}
                    </button>
                    )}
                  </div>
                </div>

                {/* DETALHES DE LOCALIZAÇÃO E CONTATO */}
                <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="tabular-nums">CNPJ {clinic.cnpj}</span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="size-3.5 shrink-0" aria-hidden />
                      {clinic.neighborhood}, {clinic.city}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    {clinic.phone && (
                      <a href={`tel:${clinic.phone}`} className="flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 transition-colors">
                        <Phone className="size-3.5" aria-hidden />
                        <span>{clinic.phone}</span>
                      </a>
                    )}
                    {clinic.whatsapp && (
                      <a href={whatsappUrl || "#"} target="_blank" rel="noreferrer" title="Conversar no WhatsApp" className="flex items-center gap-1 font-medium text-emerald-700 hover:underline dark:text-emerald-400">
                        <WhatsAppIcon className="size-3.5" />
                        <span>{clinic.whatsapp}</span>
                      </a>
                    )}
                  </div>
                </div>

                {clinic.setup && <ClinicSetupChecklist setup={clinic.setup} />}

                {/* CONTROLE DE COMISSÃO DA CONECTA SAÚDE (marketplace) */}
                {marketplace && (
                <div className="glass-well flex items-center p-3 justify-between gap-3">
                  <div>
                    <label
                      htmlFor={`commission-rate-${clinic.id}`}
                      className="block text-xs font-medium text-slate-600 dark:text-slate-400"
                    >
                      Taxa da plataforma
                    </label>
                    <div className="relative mt-0.5 flex items-center gap-1">
                      <Percent className="w-3.5 h-3.5 absolute left-2 text-slate-500 dark:text-slate-400" />
                      <input
                        id={`commission-rate-${clinic.id}`}
                        type="number"
                        step="0.1"
                        min="0"
                        max="100"
                        value={currentRate}
                        onChange={(e) =>
                          setEditingRates((prev) => ({ ...prev, [clinic.id]: parseFloat(e.target.value) || 0 }))
                        }
                        className="h-9 w-24 rounded-xl border border-slate-200 bg-white pl-7 pr-2 text-sm tabular-nums focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={!isChanged || savingId === clinic.id}
                    onClick={() => handleSaveCommission(clinic.id)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-600 px-4 text-sm font-medium text-white transition-colors hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingId === clinic.id ? "Salvando..." : "Salvar taxa"}</span>
                  </button>
                </div>
                )}

                {/* Ações com ícone e nome, em duas colunas: todos os cartões ficam da mesma altura.
                    A conversa no WhatsApp está no número, acima. */}
                <div className="mt-auto grid grid-cols-2 gap-2">
                  <ViewProceduresModal
                    clinicId={clinic.id}
                    clinicName={clinic.tradeName}
                    totalProceduresCount={clinic._count?.clinicProcedures || 0}
                  />
                  <WhatsappInstanceModal clinicId={clinic.id} clinicName={clinic.tradeName} />
                  <HospitalIntegrationModal clinicId={clinic.id} clinicName={clinic.tradeName} />
                  <InstagramAccountModal clinicId={clinic.id} clinicName={clinic.tradeName} />
                  <AiAttendantModal clinicId={clinic.id} clinicName={clinic.tradeName} />
                  <ClinicKnowledgeModal clinicId={clinic.id} clinicName={clinic.tradeName} />
                  <ClinicAttendantsModal clinicId={clinic.id} clinicName={clinic.tradeName} />
                  <WelcomeMessageModal
                    clinicId={clinic.id}
                    clinicName={clinic.tradeName}
                    initialEnabled={clinic.welcomeMessageEnabled}
                    initialText={clinic.welcomeMessageText ?? ""}
                    onSaved={(enabled, text) =>
                      setClinics((prev) =>
                        prev.map((c) =>
                          c.id === clinic.id ? { ...c, welcomeMessageEnabled: enabled, welcomeMessageText: text } : c
                        )
                      )
                    }
                  />
                </div>
              </div>
            );
          })
        )}
      </div>
      </div>
    </div>
  );
}
