"use client";

import { PageHeader } from "@/components/clinic/page-header";
import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, MessageCircle, UserPlus, Upload, X, Eye } from "lucide-react";
import { toast } from "sonner";
import {
  listContactsPage,
  createContact,
  checkContactPhone,
  getChatContactHistory,
  updateContactInfo,
  updateConversationTags,
  listContactMedia,
  listChatAgents,
  type ContactsListParams,
} from "@/actions/inbox";
import { PATIENT_SORTS, type PatientSort } from "@/lib/patient-list";
import { outcomeLabel } from "@/lib/report-metrics";
import {
  listContactsPageAdmin,
  createContactAdmin,
  checkContactPhoneAdmin,
  listClinicsForReassignment,
  importContactsAdmin,
  type ImportContactsResult,
} from "@/actions/admin-inbox";
import { getDistinctConvenios, getDistinctDoctorNames } from "@/actions/clinic";
import { parseContactsCsv, type ParsedContactRow } from "@/lib/contacts-csv";
import { formatPhone, formatCpf, toTitleCaseName } from "@/lib/format";
import { displayName, isUsableContactName } from "@/lib/contact-display";
import { splitDoctorAgendas } from "@/lib/doctor-names";
import { Badge } from "@/components/ui/badge";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { AvatarBadge } from "@/components/chat/avatar-badge";
import { PatientRecordSheet } from "@/components/chat/patient-record-sheet";
import { NewContactDialog } from "@/components/chat/new-contact-dialog";
import { PatientListTable } from "@/components/clinic/patient-list-table";
import type { PatientRecordData, UpdatePatientData } from "@/types/chat-crm";
import { errorMessage } from "@/lib/error-message";

type Scope = "clinic" | "admin";

const CONTACTS_PAGE_SIZE = 50;

type ContactRow = {
  conversationId: string;
  name: string;
  phone: string;
  cpf: string | null;
  convenio?: string | null;
  preferredDoctor?: string | null;
  rg?: string | null;
  birthDate?: string | null;
  address?: string | null;
  insuranceCardNumber?: string | null;
  notes?: string | null;
  tags?: string[];
  status: "OPEN" | "PENDING" | "RESOLVED";
  clinicName?: string;
  lastAppointment?: { date: string; doctorName: string | null } | null;
  // N4 (só na lista paginada da clínica)
  funnelStage?: string;
  acquisitionChannel?: string | null;
  lastInteractionAt?: string;
  attendant?: string | null;
  instagramUsername?: string | null;
  photoUrl?: string | null;
};

const statusLabels: Record<ContactRow["status"], string> = {
  OPEN: "Em atendimento",
  PENDING: "Novo",
  RESOLVED: "Finalizado",
};

const statusClasses: Record<ContactRow["status"], string> = {
  OPEN: "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
  PENDING: "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800",
  RESOLVED: "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700",
};

/** Remove o DDI 55 (armazenado junto no telefone do Contact) antes de formatar
 * como (DD) 9XXXX-XXXX — sem isso o formatPhone padrão desalinha os dígitos. */

function rowToPatientRecord(row: ContactRow): PatientRecordData {
  return {
    id: row.conversationId,
    name: row.name,
    phone: row.phone,
    cpf: row.cpf ?? "",
    convenio: row.convenio ?? undefined,
    preferredDoctor: row.preferredDoctor ?? undefined,
    rg: row.rg ?? undefined,
    birthDate: row.birthDate ?? undefined,
    address: row.address ?? undefined,
    insuranceCardNumber: row.insuranceCardNumber ?? undefined,
    notes: row.notes ?? undefined,
    tags: row.tags ?? [],
    consultationHistory: [],
    marketingConsentAt: (row as { marketingConsentAt?: string | null }).marketingConsentAt ?? undefined,
    marketingConsentSource: (row as { marketingConsentSource?: string | null }).marketingConsentSource ?? undefined,
    guardianName: (row as { guardianName?: string | null }).guardianName ?? undefined,
    guardianRelationship: (row as { guardianRelationship?: string | null }).guardianRelationship ?? undefined,
    guardianPhone: (row as { guardianPhone?: string | null }).guardianPhone ?? undefined,
  };
}

export function ContactsApp({ scope, basePath }: { scope: Scope; basePath: string }) {
  const router = useRouter();
  // F3: busca, filtros e página vivem na URL (?q=&page=&convenio=&doctor=) — dá pra
  // recarregar/compartilhar a tela no mesmo estado. Clínica pagina no servidor.
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const urlQ = searchParams.get("q") ?? "";
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const convenioFilter = searchParams.get("convenio") ?? "";
  const doctorFilter = searchParams.get("doctor") ?? "";
  const stageFilter = searchParams.get("etapa") ?? "";
  const ownerFilter = searchParams.get("atendente") ?? "";
  const reasonFilter = searchParams.get("motivo") ?? "";
  const sortParam = (searchParams.get("ordem") as PatientSort | null) ?? "espera";
  const sort: PatientSort = PATIENT_SORTS.some((s) => s.id === sortParam) ? sortParam : "espera";
  const [loadError, setLoadError] = useState(false);
  const [agents, setAgents] = useState<{ id: string; name: string }[]>([]);
  const [search, setSearch] = useState(urlQ);
  const [total, setTotal] = useState(0);
  const [contacts, setContacts] = useState<ContactRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Filtros "Convênio"/"Médico" — só clínica (o pedido é específico de /clinic/contatos;
  // admin mantém a tabela mais simples de hoje). Filtram em memória a lista já
  // carregada, sem query nova por filtro (mesma decisão do plano desta mudança).
  const [convenios, setConvenios] = useState<string[]>([]);
  const [doctors, setDoctors] = useState<string[]>([]);

  // Ficha do paciente (Sheet) — monta um PatientRecordData enxuto a partir da linha
  // (ver rowToPatientRecord) e busca o histórico de agendamentos sob demanda, mesmo
  // padrão "lazy" já usado no Inbox (getChatContactHistory só ao abrir).
  const [sheetContact, setSheetContact] = useState<PatientRecordData | null>(null);
  const [isSheetOpen, setIsSheetOpen] = useState(false);

  // "Agendar" rápido — mesmo ScheduleModal do Inbox, só com o Pick<Contact,...> que ele
  // realmente usa (ver schedule-modal.tsx).

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [availableClinics, setAvailableClinics] = useState<{ id: string; tradeName: string }[]>([]);

  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importClinicId, setImportClinicId] = useState("");
  const [csvText, setCsvText] = useState("");
  const [csvRows, setCsvRows] = useState<ParsedContactRow[]>([]);
  const [csvError, setCsvError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportContactsResult | null>(null);

  const updateParams = useCallback(
    (changes: Record<string, string | number | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(changes)) {
        if (value === null || value === "" || (key === "page" && value === 1)) next.delete(key);
        else next.set(key, String(value));
      }
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [searchParams, pathname, router]
  );

  // Digitação vai pra URL com atraso (e volta pra página 1).
  useEffect(() => {
    if (search === urlQ) return;
    const timeout = setTimeout(() => updateParams({ q: search, page: null }), 300);
    return () => clearTimeout(timeout);
  }, [search, urlQ, updateParams]);

  const listParams: ContactsListParams = useMemo(
    () => ({
      q: urlQ || undefined,
      page,
      convenio: convenioFilter || undefined,
      doctor: doctorFilter || undefined,
      stage: stageFilter || undefined,
      owner: ownerFilter || undefined,
      reason: reasonFilter || undefined,
      sort,
    }),
    [urlQ, page, convenioFilter, doctorFilter, stageFilter, ownerFilter, reasonFilter, sort]
  );

  const fetchContacts = useCallback(async () => {
    if (scope === "admin") {
      const result = await listContactsPageAdmin(urlQ || undefined, page);
      setContacts(result.rows);
      setTotal(result.total);
    } else {
      const result = await listContactsPage(listParams);
      setContacts(result.rows);
      setTotal(result.total);
    }
  }, [scope, urlQ, listParams]);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setLoadError(false);
    // Erro de carregamento nunca vira "nenhum paciente" (crítica 15/10/2026) — a tela
    // diz que não carregou e oferece tentar de novo.
    fetchContacts()
      .catch(() => {
        if (!cancelled) setLoadError(true);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchContacts]);

  useEffect(() => {
    if (scope === "admin") {
      listClinicsForReassignment().then(setAvailableClinics).catch(() => {});
    } else {
      getDistinctConvenios().then(setConvenios).catch(() => {});
      getDistinctDoctorNames().then(setDoctors).catch(() => {});
      listChatAgents().then((a) => setAgents(a.map((x) => ({ id: x.id, name: x.name })))).catch(() => {});
    }
  }, [scope]);

  const doctorOptions = splitDoctorAgendas(doctors);

  // Clínica e admin já vêm paginados do servidor.
  const filteredContacts = contacts;
  const pageCount = Math.max(1, Math.ceil(total / CONTACTS_PAGE_SIZE));

  async function handleOpenSheet(row: ContactRow) {
    // N1: no painel da clínica a ficha é uma página; o admin continua com a gaveta.
    if (scope === "clinic") {
      router.push(`/clinic/pacientes/${row.conversationId}`);
      return;
    }
    setSheetContact(rowToPatientRecord(row));
    setIsSheetOpen(true);
    const history = await getChatContactHistory(row.conversationId).catch(() => []);
    setSheetContact((prev) => (prev && prev.id === row.conversationId ? { ...prev, consultationHistory: history } : prev));
  }

  async function handleUpdatePatient(data: UpdatePatientData) {
    if (!sheetContact) return { success: false as const, error: "Nenhum paciente selecionado." };
    const result = await updateContactInfo(sheetContact.id, data);
    if (result.success) {
      setSheetContact((prev) => (prev ? { ...prev, ...data } : prev));
      void fetchContacts().catch(() => {});
    }
    return result;
  }

  async function handleAddTag(tag: string) {
    if (!sheetContact) return;
    const nextTags = [...sheetContact.tags, tag];
    await updateConversationTags(sheetContact.id, nextTags);
    setSheetContact((prev) => (prev ? { ...prev, tags: nextTags } : prev));
    await fetchContacts();
  }

  async function handleRemoveTag(tag: string) {
    if (!sheetContact) return;
    const nextTags = sheetContact.tags.filter((t) => t !== tag);
    await updateConversationTags(sheetContact.id, nextTags);
    setSheetContact((prev) => (prev ? { ...prev, tags: nextTags } : prev));
    await fetchContacts();
  }


  const handleCheckContactPhone = useCallback(
    (phone: string, clinicId?: string) =>
      scope === "admin" ? (clinicId ? checkContactPhoneAdmin(phone, clinicId) : Promise.resolve(null)) : checkContactPhone(phone),
    [scope]
  );

  function handleCsvChange(value: string) {
    setCsvText(value);
    setCsvError(null);
    setImportResult(null);
    if (!value.trim()) {
      setCsvRows([]);
      return;
    }
    try {
      setCsvRows(parseContactsCsv(value));
    } catch (error) {
      setCsvRows([]);
      setCsvError(error instanceof Error ? error.message : "CSV inválido.");
    }
  }

  function handleCsvFileUpload(file: File) {
    const reader = new FileReader();
    reader.onload = () => handleCsvChange(String(reader.result ?? ""));
    reader.readAsText(file, "utf-8");
  }

  function closeImportModal() {
    setIsImportModalOpen(false);
    setImportClinicId("");
    setCsvText("");
    setCsvRows([]);
    setCsvError(null);
    setImportResult(null);
  }

  async function handleImportContacts() {
    if (!importClinicId || csvRows.length === 0) return;
    setIsImporting(true);
    try {
      const result = await importContactsAdmin(importClinicId, csvRows);
      setImportResult(result);
      if (result.imported > 0) {
        toast.success(`${result.imported} contato(s) importado(s) com sucesso!`);
        await fetchContacts();
      }
      if (result.skipped.length > 0) {
        toast.error(`${result.skipped.length} linha(s) pulada(s) — confira o resumo.`);
      }
    } catch (error) {
      toast.error(errorMessage(error, "Não foi possível importar os contatos."));
    } finally {
      setIsImporting(false);
    }
  }

  return (
    // Visual "vidro" (09/11/2026, DESIGN.md §5): fundo em gradiente + cartões translúcidos.
    <div className="soft-canvas flex-1 overflow-y-auto font-sans text-slate-900 dark:text-slate-100">
    <div className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6 md:p-8">
      <PageHeader
        title="Pacientes"
        subtitle={
          loadError
            ? "Não foi possível carregar"
            : isLoading && total === 0
              ? "Carregando…"
              : `${total} paciente${total === 1 ? "" : "s"}${urlQ || convenioFilter || doctorFilter || stageFilter || ownerFilter || reasonFilter ? " com os filtros atuais" : ""}${
                  scope === "clinic" && sort === "espera" ? " · quem espera resposta aparece primeiro" : ""
                }`
        }
        actions={
        <div className="flex shrink-0 items-center gap-2">
          {scope === "admin" && (
            <button
              onClick={() => setIsImportModalOpen(true)}
              className="flex h-10 items-center gap-1.5 rounded-full bg-white/80 ring-1 ring-slate-900/5 shadow-xs dark:bg-white/[0.08] dark:ring-white/10 hover:bg-white dark:hover:bg-white/[0.14] px-4 text-sm font-medium text-slate-700 dark:text-slate-300 transition-all"
            >
              <Upload className="size-4" aria-hidden /> Importar contatos
            </button>
          )}
          <button
            onClick={() => setIsModalOpen(true)}
            className="flex h-10 items-center gap-1.5 rounded-full bg-emerald-600 hover:bg-emerald-700 px-4 text-sm font-semibold text-white transition-all shadow-[0_10px_20px_-12px_rgb(5_150_105/0.9)]"
          >
            <UserPlus className="size-4" aria-hidden /> Novo paciente
          </button>
        </div>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative max-w-md flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label="Buscar pacientes"
            placeholder="Buscar por nome, telefone, CPF ou convênio…"
            className="w-full h-10 rounded-full border border-transparent bg-white/80 ring-1 ring-slate-900/5 shadow-xs dark:bg-white/[0.08] dark:ring-white/10 pl-9 pr-3 text-sm placeholder:text-slate-500 outline-none transition-all focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
          />
        </div>
        {scope === "clinic" && (
          <>
            <select
              aria-label="Ordenar"
              value={sort}
              onChange={(e) => updateParams({ ordem: e.target.value === "espera" ? null : e.target.value, page: null })}
              className="h-9 rounded-full border border-transparent bg-white/80 ring-1 ring-slate-900/5 shadow-xs dark:bg-white/[0.08] dark:ring-white/10 px-3 text-sm text-slate-700 dark:text-slate-300"
            >
              {PATIENT_SORTS.map((s) => (
                <option key={s.id} value={s.id}>
                  Ordem: {s.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Filtrar por etapa"
              value={stageFilter}
              onChange={(e) => updateParams({ etapa: e.target.value, page: null })}
              className="h-9 rounded-full border border-transparent bg-white/80 ring-1 ring-slate-900/5 shadow-xs dark:bg-white/[0.08] dark:ring-white/10 px-3 text-sm text-slate-700 dark:text-slate-300"
            >
              <option value="">Todas as etapas</option>
              <option value="NOVOS">Novo</option>
              <option value="TRIAGEM">Em atendimento</option>
              <option value="ORCAMENTO">Orçamento</option>
              <option value="AGENDADO">Agendado</option>
              <option value="FINALIZADO">Finalizado</option>
            </select>
            <select
              aria-label="Filtrar por atendente"
              value={ownerFilter}
              onChange={(e) => updateParams({ atendente: e.target.value, page: null })}
              className="h-9 rounded-full border border-transparent bg-white/80 ring-1 ring-slate-900/5 shadow-xs dark:bg-white/[0.08] dark:ring-white/10 px-3 text-sm text-slate-700 dark:text-slate-300"
            >
              <option value="">Todas as atendentes</option>
              <option value="sem_dono">Sem dono</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            {reasonFilter && (
              <button
                type="button"
                onClick={() => updateParams({ motivo: "", page: null })}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white/80 ring-1 ring-slate-900/5 shadow-xs dark:bg-white/[0.08] dark:ring-white/10 hover:bg-white dark:hover:bg-white/[0.14] px-3 text-xs font-medium text-slate-700 dark:text-slate-200"
                aria-label={`Remover filtro de motivo: ${outcomeLabel(reasonFilter)}`}
              >
                Motivo: {outcomeLabel(reasonFilter)}
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            )}
            {convenios.length > 0 && (
            <select
              aria-label="Filtrar por convênio"
              value={convenioFilter}
              onChange={(e) => updateParams({ convenio: e.target.value, page: null })}
              className="h-9 rounded-full border border-transparent bg-white/80 ring-1 ring-slate-900/5 shadow-xs dark:bg-white/[0.08] dark:ring-white/10 px-3 text-xs text-slate-700 dark:text-slate-300"
            >
              <option value="">Todos os convênios</option>
              {convenios.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            )}
            <select
              aria-label="Filtrar por médico da última consulta"
              value={doctorFilter}
              onChange={(e) => updateParams({ doctor: e.target.value, page: null })}
              className="h-9 rounded-full border border-transparent bg-white/80 ring-1 ring-slate-900/5 shadow-xs dark:bg-white/[0.08] dark:ring-white/10 px-3 text-xs text-slate-700 dark:text-slate-300"
            >
              <option value="">Todos os médicos</option>
              <optgroup label="Médicos">
                {doctorOptions.doctors.map((d) => (
                  <option key={d} value={d}>{toTitleCaseName(d)}</option>
                ))}
              </optgroup>
              {doctorOptions.agendas.length > 0 && (
                <optgroup label="Agendas de procedimento">
                  {doctorOptions.agendas.map((d) => (
                    <option key={d} value={d}>{toTitleCaseName(d)}</option>
                  ))}
                </optgroup>
              )}
            </select>
          </>
        )}
      </div>

      {scope === "clinic" ? (
        <PatientListTable
          rows={filteredContacts}
          isLoading={isLoading}
          loadError={loadError}
          onRetry={() => {
            setIsLoading(true);
            setLoadError(false);
            fetchContacts()
              .catch(() => setLoadError(true))
              .finally(() => setIsLoading(false));
          }}
          total={total}
          listParams={listParams}
          emptyMessage={
            urlQ || convenioFilter || doctorFilter || stageFilter || ownerFilter || reasonFilter
              ? "Nenhum paciente encontrado para esse filtro."
              : "Nenhum paciente ainda. Os pacientes aparecem aqui quando falam com a clínica pelo WhatsApp ou Instagram, ou quando você cadastra em “Novo paciente”."
          }
          onChanged={fetchContacts}
        />
      ) : (
      <>
      {/* Celular: um card por paciente (a tabela de 7 colunas exigia rolar na horizontal). */}
      <ul className="lg:hidden space-y-2" aria-label="Contatos">
        {isLoading ? (
          <li className="glass-surface p-6 text-center text-sm text-slate-400">Carregando contatos...</li>
        ) : filteredContacts.length === 0 ? (
          <li className="glass-surface p-6 text-center text-sm text-slate-400 italic">
            {search || convenioFilter || doctorFilter ? "Nenhum contato encontrado para esse filtro." : "Nenhum contato cadastrado ainda."}
          </li>
        ) : (
          filteredContacts.map((contact) => (
            <li key={contact.conversationId} className="glass-surface !rounded-[1.25rem] p-3 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <button type="button" onClick={() => handleOpenSheet(contact)} aria-label={`Ver ficha de ${displayName(contact)}`} className="flex min-w-0 items-center gap-2.5 text-left">
                  <AvatarBadge name={displayName(contact)} size={36} />
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-sm text-slate-900 dark:text-slate-100">{displayName(contact)}</span>
                    {/* Contato sem nome já mostra o telefone como título — não repete. */}
                    {displayName(contact) !== formatPhone(contact.phone) && (
                      <span className="block font-mono text-xs text-slate-600 dark:text-slate-400">{formatPhone(contact.phone)}</span>
                    )}
                  </span>
                </button>
                <Badge variant="outline" className={`shrink-0 rounded-full ${statusClasses[contact.status]}`}>
                  {statusLabels[contact.status]}
                </Badge>
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                <div>
                  <dt className="text-slate-500">CPF</dt>
                  <dd className="font-mono">{contact.cpf ? formatCpf(contact.cpf) : "—"}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Convênio</dt>
                  <dd>{contact.convenio || "—"}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Última consulta</dt>
                  <dd>
                    {contact.lastAppointment ? `${contact.lastAppointment.date}${contact.lastAppointment.doctorName ? ` · ${toTitleCaseName(contact.lastAppointment.doctorName)}` : ""}` : "—"}
                  </dd>
                </div>
                {scope === "admin" && (
                  <div>
                    <dt className="text-slate-500">Clínica</dt>
                    <dd className="truncate">{contact.clinicName}</dd>
                  </div>
                )}
              </dl>
              <div className="flex gap-2">
                <button type="button" onClick={() => handleOpenSheet(contact)} className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-sm font-medium text-slate-700 dark:text-slate-200">
                  <Eye className="size-4" aria-hidden /> Ver ficha
                </button>
                <button type="button" onClick={() => router.push(`${basePath}/inbox?c=${contact.conversationId}`)} className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-slate-900 dark:bg-emerald-600 text-sm font-medium text-white">
                  <MessageCircle className="size-4" aria-hidden /> Abrir conversa
                </button>
              </div>
            </li>
          ))
        )}
      </ul>
      <div className="hidden lg:block overflow-hidden glass-surface">
        <Table>
          <TableHeader>
            <TableRow className="bg-slate-900/[0.03] dark:bg-white/[0.04]">
              <TableHead>Paciente</TableHead>
              <TableHead>Telefone</TableHead>
              <TableHead>CPF / Convênio</TableHead>
              <TableHead>Última Consulta</TableHead>
              {scope === "admin" && <TableHead>Clínica</TableHead>}
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={scope === "admin" ? 7 : 6} className="py-8 text-center text-sm text-slate-400 whitespace-normal">
                  Carregando contatos...
                </TableCell>
              </TableRow>
            ) : filteredContacts.length === 0 ? (
              <TableRow>
                <TableCell colSpan={scope === "admin" ? 7 : 6} className="py-8 text-center text-sm text-slate-400 italic whitespace-normal">
                  {search || convenioFilter || doctorFilter ? "Nenhum contato encontrado para esse filtro." : "Nenhum contato cadastrado ainda."}
                </TableCell>
              </TableRow>
            ) : (
              filteredContacts.map((contact) => (
                <TableRow key={contact.conversationId} className="border-slate-100 dark:border-slate-800/60">
                  <TableCell>
                    <button
                      type="button"
                      onClick={() => handleOpenSheet(contact)}
                      aria-label={`Ver ficha de ${displayName(contact)}`}
                      className="flex items-center gap-2.5 text-left hover:underline decoration-slate-400 underline-offset-2"
                    >
                      <AvatarBadge name={displayName(contact)} size={32} />
                      {isUsableContactName(contact.name) ? (
                        <span className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate max-w-[220px]">{displayName(contact)}</span>
                      ) : (
                        <span className="text-sm italic text-slate-500 dark:text-slate-400">Sem nome</span>
                      )}
                    </button>
                  </TableCell>
                  <TableCell className="font-mono text-xs text-slate-600 dark:text-slate-400">
                    {formatPhone(contact.phone)}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col gap-1">
                      <span className="font-mono text-xs text-slate-600 dark:text-slate-400">{contact.cpf ? formatCpf(contact.cpf) : "—"}</span>
                      {contact.convenio && (
                        <Badge variant="outline" className="rounded-md w-fit text-xs px-1.5 py-0 h-4.5">
                          {contact.convenio}
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-xs text-slate-600 dark:text-slate-400">
                    {contact.lastAppointment ? (
                      <div>
                        <p>{contact.lastAppointment.date}</p>
                        {contact.lastAppointment.doctorName && (
                          <p className="text-slate-500 dark:text-slate-400">{toTitleCaseName(contact.lastAppointment.doctorName)}</p>
                        )}
                      </div>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  {scope === "admin" && (
                    <TableCell className="text-slate-600 dark:text-slate-400">{contact.clinicName}</TableCell>
                  )}
                  <TableCell>
                    <Badge variant="outline" className={`rounded-full ${statusClasses[contact.status]}`}>
                      {statusLabels[contact.status]}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => handleOpenSheet(contact)}
                        title="Ver ficha"
                        aria-label={`Ver ficha de ${displayName(contact)}`}
                        className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200"
                      >
                        <Eye className="size-3.5" />
                      </button>
                      <button
                        onClick={() => router.push(`${basePath}/inbox?c=${contact.conversationId}`)}
                        type="button"
                        title="Abrir conversa"
                        aria-label={`Abrir conversa com ${displayName(contact)}`}
                        className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 dark:bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white transition-all hover:bg-slate-800 dark:hover:bg-emerald-500"
                      >
                        <MessageCircle className="size-3.5" />
                      </button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      </>
      )}

      {total > 0 && (
        <nav aria-label="Paginação de contatos" className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600 dark:text-slate-300">
          <span>
            Mostrando {(page - 1) * CONTACTS_PAGE_SIZE + 1}–{Math.min(page * CONTACTS_PAGE_SIZE, total)} de {total} contato(s)
          </span>
          <span className="inline-flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || isLoading}
              onClick={() => updateParams({ page: page - 1 })}
              className="rounded-full bg-white/80 ring-1 ring-slate-900/5 shadow-xs dark:bg-white/[0.08] dark:ring-white/10 hover:bg-white dark:hover:bg-white/[0.14] px-3 py-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Anterior
            </button>
            <span aria-current="page">Página {page} de {pageCount}</span>
            <button
              type="button"
              disabled={page >= pageCount || isLoading}
              onClick={() => updateParams({ page: page + 1 })}
              className="rounded-full bg-white/80 ring-1 ring-slate-900/5 shadow-xs dark:bg-white/[0.08] dark:ring-white/10 hover:bg-white dark:hover:bg-white/[0.14] px-3 py-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Próxima
            </button>
          </span>
        </nav>
      )}

      {sheetContact && (
        <PatientRecordSheet
          contact={sheetContact}
          open={isSheetOpen}
          onOpenChange={setIsSheetOpen}
          onUpdatePatient={handleUpdatePatient}
          onAddTag={handleAddTag}
          onRemoveTag={handleRemoveTag}
          onLoadMedia={scope === "clinic" ? listContactMedia : undefined}
        />
      )}


      <NewContactDialog
        open={isModalOpen}
        onOpenChange={setIsModalOpen}
        clinics={scope === "admin" ? availableClinics : undefined}
        onCheckPhone={handleCheckContactPhone}
        onCreate={async (input) => {
          const conversationId =
            scope === "admin"
              ? await createContactAdmin(input.name, input.phone, input.clinicId ?? "", input.extra)
              : await createContact(input.name, input.phone, input.extra);
          toast.success("Contato cadastrado com sucesso!");
          router.push(`${basePath}/inbox?c=${conversationId}`);
        }}
        onOpenExisting={async (existing, input) => {
          // Existe em outra clínica (sem conversa aqui): createContact só cria a conversa.
          const conversationId =
            existing.conversationId ??
            (scope === "admin"
              ? await createContactAdmin(existing.name, input.phone, input.clinicId ?? "")
              : await createContact(existing.name, input.phone));
          router.push(`${basePath}/inbox?c=${conversationId}`);
        }}
      />

      {isImportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-xs p-4">
          <div className="max-w-lg w-full bg-white dark:bg-slate-900 rounded-2xl p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="font-semibold text-slate-900 dark:text-slate-100 text-sm flex items-center gap-2">
                <Upload className="w-4 h-4 text-emerald-600" />
                Importar Contatos
              </h3>
              <button type="button" onClick={closeImportModal}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Clínica:</label>
                <select
                  required
                  value={importClinicId}
                  onChange={(event) => setImportClinicId(event.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 mt-1"
                >
                  <option value="" disabled>Escolha a clínica...</option>
                  {availableClinics.map((clinic) => (
                    <option key={clinic.id} value={clinic.id}>{clinic.tradeName}</option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="contacts-csv" className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Lista de contatos (CSV — vírgula ou ponto-e-vírgula, cabeçalho opcional)
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" /> Enviar arquivo
                    <input
                      type="file"
                      accept=".csv,text/csv"
                      className="hidden"
                      onChange={(event) => event.target.files?.[0] && handleCsvFileUpload(event.target.files[0])}
                    />
                  </label>
                </div>
                <textarea
                  id="contacts-csv"
                  rows={6}
                  value={csvText}
                  onChange={(event) => handleCsvChange(event.target.value)}
                  placeholder={"nome,telefone\nMaria Silva,77999998888"}
                  className="w-full mt-1 px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 resize-none"
                />
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Sem cabeçalho, assume a ordem nome, telefone, cpf. Com cabeçalho, as colunas podem vir em
                  qualquer ordem — precisa ter uma coluna de nome e uma de telefone (CPF é opcional).
                </p>
                {csvError && <p className="mt-1 text-xs font-semibold text-red-600 dark:text-red-400">{csvError}</p>}
                {csvRows.length > 0 && (
                  <p className="mt-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    {csvRows.length} contato(s) reconhecido(s).
                  </p>
                )}
              </div>

              {csvRows.length > 0 && (
                <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                  {csvRows.map((row, index) => (
                    <div key={index} className="px-3 py-1.5 text-xs flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">{row.name}</span>
                      <span className="font-mono text-slate-500 dark:text-slate-400 shrink-0">{row.phone}</span>
                    </div>
                  ))}
                </div>
              )}

              {importResult && (
                <div className="rounded-xl bg-slate-100 dark:bg-slate-800/60 p-3 space-y-1.5">
                  <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    {importResult.imported} contato(s) importado(s).
                  </p>
                  {importResult.skipped.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-red-600 dark:text-red-400">
                        {importResult.skipped.length} pulado(s):
                      </p>
                      {importResult.skipped.map((item, index) => (
                        <p key={index} className="text-xs text-slate-500 dark:text-slate-400">
                          {item.name || "(sem nome)"} — {item.phone || "(sem telefone)"}: {item.reason}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isImporting || !importClinicId || csvRows.length === 0}
                onClick={handleImportContacts}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold text-xs rounded-full shadow-sm"
              >
                {isImporting ? "Importando..." : "Importar Contatos"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
    </div>
  );
}
