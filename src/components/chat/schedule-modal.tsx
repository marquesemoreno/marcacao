"use client";

import { nextSlotAfter } from '@/lib/appointment-slots';
import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Contact } from '@/types/chat-crm';
import { X, Calendar, CheckCircle2 } from 'lucide-react';
import { createClinicAppointment } from '@/actions/appointments';
import { formatCurrency, appointmentTypeLabels } from '@/lib/format';
import type { PlainClinicProcedureItem } from '@/lib/serialize';
import { useDialogA11y } from '@/hooks/use-dialog-a11y';
import { useClickOutside } from '@/hooks/use-click-outside';
import { errorMessage } from '@/lib/error-message';

type BridgeDoctor = { id: number; nome: string; crm: string; especialidade: string | null };
type BridgeConvenio = { id: number; nome: string };
type BridgePatient = { id: number; nome: string; cpf: string | null };

/** Máscara visual de CPF enquanto digita — "000.000.000-00". */
function formatCpfMask(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 11);
  return digits
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d{1,2})$/, '$1-$2');
}

interface ScheduleModalProps {
  // Só usa name/cpf/phone de verdade — tipo estreitado de propósito pra dar pra reusar
  // este modal em telas que não têm o Contact "rico" do Inbox (ex: /clinic/contatos,
  // ver contacts-app.tsx), sem precisar montar um objeto fake com 30 campos.
  contact: Pick<Contact, 'name' | 'cpf' | 'phone'>;
  isOpen: boolean;
  onClose: () => void;
  /** Clínica-scoped usa a clínica da sessão; Admin passa o clinicId da conversa selecionada.
   * convenioId só existe no fluxo hospitalar — afeta o preço exibido. */
  fetchProcedures: (convenioId?: string) => Promise<PlainClinicProcedureItem[]>;
  /** Só clínicas com integração hospitalar (Santa Clara) retornam médicos — vazio pras demais. */
  fetchDoctors?: () => Promise<BridgeDoctor[]>;
  /** Idem — lista de convênios pra escolher no agendamento hospitalar. */
  fetchConvenios?: () => Promise<BridgeConvenio[]>;
  /** Idem — só quando há integração hospitalar dá pra ver a agenda antes de marcar. */
  fetchAgenda?: (medicoId: number, date: string) => Promise<string[]>;
  /** Idem — busca paciente já cadastrado no sistema hospitalar por nome. */
  fetchPatients?: (query: string) => Promise<BridgePatient[]>;
  /** Pré-seleciona um procedimento ao abrir (ex: vindo do DocumentReviewCard, ver
   * handleOpenScheduleWithProcedure em inbox-layout.tsx) — só tem efeito se o id
   * estiver na lista retornada por fetchProcedures(); undefined abre vazio normalmente. */
  initialProcedureId?: string;
  /** Pré-preenchimento vindo da grade da Agenda (/clinic/agenda): clique num horário
   * vazio abre já com data, hora e médico. Médico casa pelo nome (a ponte só devolve nome). */
  initialDate?: string;
  initialTime?: string;
  initialDoctorName?: string;
  onConfirmSchedule: (scheduleData: {
    appointmentId: string;
    /** Link assinado da guia (só agendamento do catálogo; ponte não tem guia). */
    guideId?: string | null;
    specialty: string;
    doctor: string;
    date: string;
    time: string;
    price: string;
    /** Dados crus pra confirmação ao paciente (src/lib/booking-confirmation.ts). */
    doctorName?: string | null;
    rawTime?: string | null;
    arrivalOrder?: boolean;
    priceValue?: number | null;
    sendToPatient?: boolean;
    /** Agenda (sem conversa aberta): pra mandar a confirmação pelo telefone. */
    patientName?: string;
    patientPhone?: string;
  }) => void;
}

export const ScheduleModal: React.FC<ScheduleModalProps> = ({
  contact,
  isOpen,
  onClose,
  fetchProcedures,
  fetchDoctors,
  fetchConvenios,
  fetchAgenda,
  fetchPatients,
  initialProcedureId,
  initialDate,
  initialTime,
  initialDoctorName,
  onConfirmSchedule,
}) => {
  // Sem telefone no contato (ex: novo agendamento pela Agenda) o modal pede o número.
  const [phone, setPhone] = useState(contact.phone || '');
  const [procedures, setProcedures] = useState<PlainClinicProcedureItem[]>([]);
  const [loadingProcedures, setLoadingProcedures] = useState(false);
  const [procedureId, setProcedureId] = useState('');
  const [doctors, setDoctors] = useState<BridgeDoctor[]>([]);
  const [doctorId, setDoctorId] = useState('');
  const [convenios, setConvenios] = useState<BridgeConvenio[]>([]);
  const [convenioId, setConvenioId] = useState('');
  const [patientName, setPatientName] = useState(contact.name);
  const [patientId, setPatientId] = useState('');
  const [patientSuggestions, setPatientSuggestions] = useState<BridgePatient[]>([]);
  const [isPatientDropdownOpen, setIsPatientDropdownOpen] = useState(false);
  const patientDropdownRef = useClickOutside<HTMLDivElement>(isPatientDropdownOpen, () => setIsPatientDropdownOpen(false));
  const [cpf, setCpf] = useState(contact.cpf || '');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [notes, setNotes] = useState('');
  // Confirmação ao paciente pelo WhatsApp ao agendar (Etapa 2.4) — marcada por padrão.
  const [sendToPatient, setSendToPatient] = useState(true);
  const [timeMode, setTimeMode] = useState<'scheduled' | 'arrival'>('scheduled');
  // Horário sugerido (último da agenda do médico + 10 min) — só vale enquanto a atendente não
  // digitou nem veio da grade da agenda com um horário já escolhido.
  const [timeTouched, setTimeTouched] = useState(false);
  const [suggestedTime, setSuggestedTime] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [occupiedTimes, setOccupiedTimes] = useState<string[]>([]);
  const [loadingAgenda, setLoadingAgenda] = useState(false);
  const [doctorQuery, setDoctorQuery] = useState('');
  const [isDoctorDropdownOpen, setIsDoctorDropdownOpen] = useState(false);
  const doctorDropdownRef = useClickOutside<HTMLDivElement>(isDoctorDropdownOpen, () => setIsDoctorDropdownOpen(false));
  const [procedureQuery, setProcedureQuery] = useState('');
  const [isProcedureDropdownOpen, setIsProcedureDropdownOpen] = useState(false);
  const procedureDropdownRef = useClickOutside<HTMLDivElement>(isProcedureDropdownOpen, () => setIsProcedureDropdownOpen(false));

  useEffect(() => {
    if (!isOpen) return;
    setPatientName(contact.name);
    setPatientId('');
    setPatientSuggestions([]);
    setIsPatientDropdownOpen(false);
    setCpf(contact.cpf || '');
    setProcedureId('');
    setDoctorId('');
    setConvenioId('');
    setPhone(contact.phone || '');
    setDate(initialDate ?? '');
    setTime(initialTime ?? '');
    setTimeTouched(!!initialTime);
    setSuggestedTime(null);
    setNotes('');
    setTimeMode('scheduled');
    setIsSuccess(false);
    setHasAttemptedSubmit(false);
    setOccupiedTimes([]);
    setDoctorQuery('');
    setIsDoctorDropdownOpen(false);
    setLoadingProcedures(true);
    fetchProcedures()
      .then((items) => {
        setProcedures(items);
        // Prioridade: pré-seleção explícita (ex: vinda do DocumentReviewCard), senão
        // só 1 procedimento cadastrado (comum nas clínicas com integração hospitalar,
        // que hoje só oferecem "Consulta") — pré-seleciona pra não obrigar o
        // atendente a escolher algo que não tem outra opção.
        if (initialProcedureId && items.some((item) => item.id === initialProcedureId)) {
          setProcedureId(initialProcedureId);
        } else if (items.length === 1) {
          setProcedureId(items[0].id);
        }
      })
      .finally(() => setLoadingProcedures(false));
    fetchDoctors?.()
      .then((items) => {
        setDoctors(items);
        if (initialDoctorName) {
          const wanted = initialDoctorName.trim().toLowerCase();
          const match = items.find((d) => d.nome.trim().toLowerCase() === wanted);
          if (match) setDoctorId(String(match.id));
        }
      })
      .catch(() => setDoctors([]));
    fetchConvenios?.()
      .then((items) => {
        setConvenios(items);
        // Pré-seleciona "Particular" (o padrão de sempre) pra não obrigar escolha
        // quando é o caso mais comum — o atendente troca se for outro convênio.
        const particular = items.find((c) => c.nome.trim().toUpperCase() === 'PARTICULAR');
        if (particular) setConvenioId(String(particular.id));
      })
      .catch(() => setConvenios([]));
    // fetchProcedures/fetchDoctors/fetchConvenios são recriadas a cada render do pai — só precisamos rodar quando o modal abre.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, contact.cpf, contact.name]);

  // Convênio afeta o preço exibido do procedimento — rebusca quando o atendente troca.
  useEffect(() => {
    if (!isOpen || !fetchConvenios) return;
    setLoadingProcedures(true);
    fetchProcedures(convenioId || undefined)
      .then(setProcedures)
      .finally(() => setLoadingProcedures(false));
    // Só quando o convênio muda de fato (a busca inicial já roda no efeito de abertura acima).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [convenioId]);

  // Busca a agenda do médico assim que ele e a data estiverem escolhidos —
  // mostra o que já está ocupado antes do atendente digitar um horário às cegas.
  useEffect(() => {
    if (!isOpen || !fetchAgenda || !doctorId || !date) {
      setOccupiedTimes([]);
      return;
    }
    let cancelled = false;
    setLoadingAgenda(true);
    fetchAgenda(Number(doctorId), date)
      .then((horarios) => {
        if (!cancelled) setOccupiedTimes(horarios);
      })
      .catch(() => {
        if (!cancelled) setOccupiedTimes([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingAgenda(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, fetchAgenda, doctorId, date]);

  // Ordem de chegada: a atendente digita o primeiro horário do dia ("a partir de") e, com médico
  // e data escolhidos, cada paciente seguinte vem com o último horário + 10 min (08:00 → 08:10 →
  // 08:20…). Horário marcado não muda: continua livre.
  useEffect(() => {
    if (!isOpen || timeMode !== 'arrival') {
      setSuggestedTime(null);
      // Saiu da Chegada: some a sugestão (horário digitado pela atendente fica).
      if (!timeTouched && timeMode === 'scheduled') setTime('');
      return;
    }
    if (loadingAgenda || !doctorId || !date) {
      setSuggestedTime(null);
      return;
    }
    const next = nextSlotAfter(occupiedTimes);
    setSuggestedTime(next);
    // Sem marcação no dia: limpa a sugestão antiga (de outra data/médico) até ela digitar.
    if (!timeTouched) setTime(next ?? '');
  }, [isOpen, timeMode, loadingAgenda, doctorId, date, occupiedTimes, timeTouched]);

  // Cada procedimento já vem com um jeito padrão de atender (horário marcado ou ordem de
  // chegada) — troca o toggle sozinho quando o atendente escolhe outro procedimento, sem
  // travar: ele ainda pode alternar manualmente depois se preferir o outro modo.
  useEffect(() => {
    const procedure = procedures.find((p) => p.id === procedureId);
    if (!procedure) return;
    setTimeMode(procedure.appointmentType === 'ARRIVAL_ORDER' ? 'arrival' : 'scheduled');
  }, [procedureId, procedures]);

  // Busca paciente já cadastrado por nome enquanto digita — debounce de 300ms pra não
  // disparar uma consulta no Firebird a cada tecla. Só roda com o dropdown aberto (o
  // atendente está de fato editando o nome, não só vendo o valor pré-preenchido do contato).
  useEffect(() => {
    if (!isOpen || !fetchPatients || !isPatientDropdownOpen) return;
    const trimmed = patientName.trim();
    if (trimmed.length < 2) {
      setPatientSuggestions([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      fetchPatients(trimmed)
        .then((items) => {
          if (!cancelled) setPatientSuggestions(items);
        })
        .catch(() => {
          if (!cancelled) setPatientSuggestions([]);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, fetchPatients, isPatientDropdownOpen, patientName]);

  const dialogRef = useDialogA11y<HTMLDivElement>(isOpen, onClose);

  if (!isOpen) return null;

  const selectedProcedure = procedures.find((p) => p.id === procedureId);
  const requiresDoctor = doctors.length > 0;
  const selectedDoctor = doctors.find((d) => String(d.id) === doctorId);
  const normalizedDoctorQuery = doctorQuery.trim().toLowerCase();
  const filteredDoctors = normalizedDoctorQuery
    ? doctors.filter(
        (d) =>
          d.nome.toLowerCase().includes(normalizedDoctorQuery) ||
          d.crm.toLowerCase().includes(normalizedDoctorQuery) ||
          d.especialidade?.toLowerCase().includes(normalizedDoctorQuery)
      )
    : doctors;
  const normalizedProcedureQuery = procedureQuery.trim().toLowerCase();
  const filteredProcedures = normalizedProcedureQuery
    ? procedures.filter(
        (p) =>
          p.procedure.name.toLowerCase().includes(normalizedProcedureQuery) ||
          p.procedure.tussCode?.toLowerCase().includes(normalizedProcedureQuery)
      )
    : procedures;
  const hasFullName = patientName.trim().split(/\s+/).filter(Boolean).length >= 2;
  const missingFields = [
    !hasFullName && "nome completo",
    !procedureId && "procedimento",
    !date && "data",
    phone.replace(/\D/g, '').length < 10 && "telefone",
    requiresDoctor && !doctorId && "médico",
    timeMode === 'arrival' && !time && "horário de chegada",
  ].filter((field): field is string => Boolean(field));

  // Campo pendente só ganha destaque de erro depois da primeira tentativa de
  // envio — sem isso, um formulário recém-aberto (tudo vazio, por design) já
  // nasceria com bordas vermelhas em todo campo, o que é mais ruído que ajuda.
  const nameError = hasAttemptedSubmit && !hasFullName;
  const doctorError = hasAttemptedSubmit && requiresDoctor && !doctorId;
  const procedureError = hasAttemptedSubmit && !procedureId;
  const dateError = hasAttemptedSubmit && !date;
  const timeError = hasAttemptedSubmit && timeMode === 'arrival' && !time;

  const labelClass = "block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5";
  const inputClass = (hasError: boolean) =>
    `w-full h-10 text-sm rounded-lg border bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 focus:outline-none focus:ring-2 transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
      hasError
        ? 'border-red-400 focus:ring-red-200 dark:focus:ring-red-900/40'
        : 'border-slate-200 dark:border-slate-700 focus:ring-emerald-500/20 focus:border-emerald-400'
    }`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (missingFields.length > 0) {
      setHasAttemptedSubmit(true);
      return;
    }
    if (!procedureId || !date || !selectedProcedure) return;

    setSubmitting(true);
    try {
      const result = await createClinicAppointment({
        patientName,
        patientCpf: cpf || undefined,
        patientPhone: phone,
        clinicProcedureId: procedureId,
        date,
        timeSlot: time || undefined,
        arrivalOrder: timeMode === 'arrival' ? true : undefined,
        medicoId: doctorId || undefined,
        convenioId: convenioId || undefined,
        patientId: patientId || undefined,
        notes: notes.trim() || undefined,
        sendToPatient,
      });
      if (!result.ok) return void toast.error(result.error);
      const appointment = result.data;

      setIsSuccess(true);
      const price = formatCurrency(selectedProcedure.promotionalPrice ?? selectedProcedure.price);
      setTimeout(() => {
        onConfirmSchedule({
          appointmentId: appointment.id,
          guideId: (appointment as { guideId?: string }).guideId ?? null,
          specialty: selectedProcedure.procedure.name,
          doctor: doctors.find((d) => String(d.id) === String(doctorId))?.nome ?? '',
          date,
          time: time ? (timeMode === 'arrival' ? `${time} (ordem de chegada)` : time) : 'Ordem de chegada',
          price,
          doctorName: doctors.find((d) => String(d.id) === String(doctorId))?.nome ?? null,
          rawTime: time || null,
          arrivalOrder: timeMode === 'arrival',
          priceValue: Number(selectedProcedure.promotionalPrice ?? selectedProcedure.price) || null,
          sendToPatient,
          patientName,
          patientPhone: phone,
        });
        setIsSuccess(false);
        onClose();
      }, 1200);
    } catch (error) {
      toast.error(errorMessage(error, 'Não foi possível criar o agendamento.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    // Painel vira uma coluna de verdade no layout a partir do breakpoint sm (sm:static
    // cancela o fixed) — a conversa (flex-1) encolhe pra abrir espaço, igual já acontece
    // com o painel "Perfil & CRM". Sem fundo escurecido, atendente continua conversando
    // com o paciente enquanto preenche o agendamento. Em telas pequenas continua como
    // modal de tela cheia sobreposto, já que não sobra espaço pra mostrar os dois juntos.
    <div className="fixed sm:static inset-0 sm:inset-auto sm:h-full sm:w-[640px] sm:shrink-0 z-50 sm:z-auto flex items-end sm:items-stretch justify-center p-0 bg-slate-900/60 sm:bg-transparent backdrop-blur-sm sm:backdrop-blur-none animate-in fade-in duration-200">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="schedule-modal-title"
        tabIndex={-1}
        // max-h garante um limite de altura mesmo no modal de tela cheia do mobile — sem
        // isso o rodapé com "Confirmar/Cancelar" podia ficar fora da área visível quando o
        // formulário crescia (médico, convênio, agenda ocupada), sem jeito de rolar até ele.
        // Largura maior (640px, não mais 420px) + grid de 2 colunas abaixo elimina a rolagem
        // vertical excessiva que existia com os campos empilhados um por um.
        className="bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-none shadow-2xl sm:shadow-none sm:border-l border-slate-100 dark:border-slate-800 max-w-lg sm:max-w-none w-full max-h-[92dvh] sm:max-h-none sm:h-full animate-in slide-in-from-bottom-6 sm:slide-in-from-right duration-200 outline-none flex flex-col"
      >
        <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center font-bold shadow-2xs">
              <Calendar className="w-4 h-4" />
            </div>
            <div>
              <h3 id="schedule-modal-title" className="font-bold text-slate-900 dark:text-slate-100 text-sm sm:text-base">Novo Agendamento Rápido</h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 truncate max-w-[220px] sm:max-w-xs">Paciente: {contact.name}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Fechar"
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 size-11 flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors -mr-1.5"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {isSuccess ? (
          <div className="flex-1 min-h-0 overflow-y-auto p-8 text-center flex flex-col items-center justify-center gap-3 animate-in zoom-in-95 duration-300">
            <div className="w-14 h-14 bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 rounded-full flex items-center justify-center shadow-xs">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h4 className="text-lg font-bold text-slate-900 dark:text-slate-100">Agendamento Confirmado!</h4>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 max-w-xs leading-relaxed">
              A consulta foi integrada à agenda médica e a confirmação foi enviada ao paciente pelo WhatsApp.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6 space-y-4">
            {/* Linha 1 (full width): Nome Completo */}
            <div className="relative" ref={patientDropdownRef}>
              <label className={labelClass}>Nome Completo</label>
              <div className="relative">
                <input
                  type="text"
                  value={patientName}
                  onChange={(e) => {
                    setPatientName(e.target.value);
                    setPatientId('');
                  }}
                  onFocus={() => fetchPatients && setIsPatientDropdownOpen(true)}
                  placeholder="Nome e sobrenome do paciente"
                  className={`${inputClass(nameError)} ${patientId ? 'pr-9' : ''}`}
                  autoComplete="off"
                />
                {patientId && (
                  <CheckCircle2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-emerald-500" />
                )}
              </div>
              {fetchPatients && isPatientDropdownOpen && patientSuggestions.length > 0 && (
                <div className="absolute left-0 right-0 mt-1 max-h-56 overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-lg py-1.5 z-50 animate-in fade-in zoom-in-95 duration-100">
                  {patientSuggestions.map((patient) => (
                    <button
                      key={patient.id}
                      type="button"
                      onClick={() => {
                        setPatientName(patient.nome);
                        setPatientId(String(patient.id));
                        if (patient.cpf) setCpf(formatCpfMask(patient.cpf));
                        setIsPatientDropdownOpen(false);
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <p className="text-sm text-slate-700 dark:text-slate-200">{patient.nome}</p>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {patient.cpf ? `CPF: ${formatCpfMask(patient.cpf)}` : 'Sem CPF cadastrado'}
                      </p>
                    </button>
                  ))}
                </div>
              )}
              <p className="mt-1 text-xs text-muted-foreground">
                {patientId
                  ? 'Paciente já cadastrado no sistema da clínica — edite o nome pra buscar outro.'
                  : 'O nome do contato no WhatsApp costuma vir incompleto — confirme ou corrija aqui antes de agendar.'}
              </p>
            </div>

            {/* Linha 2: Médico | Convênio */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {requiresDoctor && (
                <div className="relative" ref={doctorDropdownRef}>
                  <label className={labelClass}>Médico / Especialista</label>
                  <input
                    type="text"
                    value={
                      isDoctorDropdownOpen
                        ? doctorQuery
                        : selectedDoctor
                          ? `Dr(a). ${selectedDoctor.nome}${selectedDoctor.especialidade ? ` — ${selectedDoctor.especialidade}` : ''}`
                          : doctorQuery
                    }
                    onChange={(e) => {
                      setDoctorQuery(e.target.value);
                      setDoctorId('');
                    }}
                    onFocus={() => {
                      setDoctorQuery('');
                      setIsDoctorDropdownOpen(true);
                    }}
                    placeholder="Digite pra buscar um médico..."
                    className={inputClass(doctorError)}
                    autoComplete="off"
                  />
                  {isDoctorDropdownOpen && (
                    <div className="absolute left-0 right-0 mt-1 max-h-56 overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-lg py-1.5 z-50 animate-in fade-in zoom-in-95 duration-100">
                      {filteredDoctors.length === 0 ? (
                        <p className="px-3 py-2 text-xs text-slate-500 dark:text-slate-400">Nenhum médico encontrado.</p>
                      ) : (
                        <>
                          {filteredDoctors.slice(0, 50).map((doctor) => (
                            <button
                              key={doctor.id}
                              type="button"
                              onClick={() => {
                                setDoctorId(String(doctor.id));
                                setDoctorQuery('');
                                setIsDoctorDropdownOpen(false);
                              }}
                              className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              <p className="text-sm text-slate-700 dark:text-slate-200">
                                Dr(a). {doctor.nome} <span className="text-slate-400 dark:text-slate-500">(CRM: {doctor.crm})</span>
                              </p>
                              {doctor.especialidade && (
                                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{doctor.especialidade}</p>
                              )}
                            </button>
                          ))}
                          {filteredDoctors.length > 50 && (
                            <p className="px-3 py-1.5 text-xs text-slate-400 dark:text-slate-500 border-t border-slate-100 dark:border-slate-800 mt-1">
                              +{filteredDoctors.length - 50} médicos — digite pra refinar a busca.
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}

              {fetchConvenios && convenios.length > 0 && (
                <div>
                  <label className={labelClass}>Convênio</label>
                  <select
                    value={convenioId}
                    onChange={(e) => setConvenioId(e.target.value)}
                    className={inputClass(false)}
                  >
                    {convenios.map((convenio) => (
                      <option key={convenio.id} value={convenio.id}>
                        {convenio.nome}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Linha 3: Procedimento | CPF */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="relative" ref={procedureDropdownRef}>
                <label className={labelClass}>Procedimento Médico</label>
                <input
                  type="text"
                  value={
                    isProcedureDropdownOpen
                      ? procedureQuery
                      : selectedProcedure
                        ? `${selectedProcedure.procedure.name}${selectedProcedure.procedure.tussCode ? ` (${selectedProcedure.procedure.tussCode})` : ''}`
                        : procedureQuery
                  }
                  onChange={(e) => {
                    setProcedureQuery(e.target.value);
                    setProcedureId('');
                  }}
                  onFocus={() => {
                    setProcedureQuery('');
                    setIsProcedureDropdownOpen(true);
                  }}
                  placeholder={loadingProcedures ? 'Carregando opções...' : 'Nome ou código do procedimento...'}
                  className={inputClass(procedureError)}
                  autoComplete="off"
                  disabled={loadingProcedures}
                />
                {isProcedureDropdownOpen && (
                  <div className="absolute left-0 right-0 mt-1 max-h-56 overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-lg py-1.5 z-50 animate-in fade-in zoom-in-95 duration-100">
                    {filteredProcedures.length === 0 ? (
                      <p className="px-3 py-2 text-xs text-slate-500 dark:text-slate-400">Nenhum procedimento encontrado.</p>
                    ) : (
                      <>
                        {filteredProcedures.slice(0, 50).map((procedure) => {
                          const effectivePrice = procedure.promotionalPrice ?? procedure.price;
                          return (
                            <button
                              key={procedure.id}
                              type="button"
                              onClick={() => {
                                setProcedureId(procedure.id);
                                setProcedureQuery('');
                                setIsProcedureDropdownOpen(false);
                              }}
                              className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              <p className="text-sm text-slate-700 dark:text-slate-200">
                                {procedure.procedure.name}
                                {procedure.procedure.tussCode && (
                                  <span className="text-slate-400 dark:text-slate-500"> ({procedure.procedure.tussCode})</span>
                                )}
                              </p>
                              {/* Preço 0 normalmente é "ainda não cadastrado" (ex: procedimentos vindos da
                                  integração hospitalar) — melhor omitir do que mostrar R$ 0,00. */}
                              {effectivePrice > 0 && (
                                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{formatCurrency(effectivePrice)}</p>
                              )}
                            </button>
                          );
                        })}
                        {filteredProcedures.length > 50 && (
                          <p className="px-3 py-1.5 text-xs text-slate-400 dark:text-slate-500 border-t border-slate-100 dark:border-slate-800 mt-1">
                            +{filteredProcedures.length - 50} procedimentos — digite pra refinar a busca.
                          </p>
                        )}
                      </>
                    )}
                  </div>
                )}
                {selectedProcedure && (
                  <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800 p-2 rounded-lg border border-slate-100 dark:border-slate-700">
                    <span className="font-medium text-slate-700 dark:text-slate-300">{appointmentTypeLabels[selectedProcedure.appointmentType]}</span>
                    {selectedProcedure.procedure.preparationInstructions &&
                      ` · Preparo: ${selectedProcedure.procedure.preparationInstructions}`}
                  </p>
                )}
              </div>

              {!contact.phone && (
                <div>
                  <label className={labelClass}>Telefone (WhatsApp)</label>
                  <input
                    type="tel"
                    inputMode="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="(77) 99999-9999"
                    className={inputClass(hasAttemptedSubmit && phone.replace(/\D/g, '').length < 10)}
                  />
                </div>
              )}

              <div>
                <label className={labelClass}>CPF (opcional)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={cpf}
                  onChange={(e) => setCpf(formatCpfMask(e.target.value))}
                  placeholder="000.000.000-00"
                  maxLength={14}
                  className={`${inputClass(false)} font-mono`}
                />
              </div>
            </div>

            {/* Linha 4: Data | Horário (com switch segmentado Marcado/Chegada) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className={labelClass}>Data</label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  min={new Date().toISOString().slice(0, 10)}
                  className={inputClass(dateError)}
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5 gap-2">
                  <label className={`${labelClass} mb-0`}>Horário</label>
                  <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-950 shrink-0">
                    <button
                      type="button"
                      onClick={() => setTimeMode('scheduled')}
                      className={`px-2 py-1 rounded text-xs font-semibold transition-colors ${
                        timeMode === 'scheduled'
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                      }`}
                    >
                      Marcado
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTimeMode('arrival');
                      }}
                      className={`px-2 py-1 rounded text-xs font-semibold transition-colors ${
                        timeMode === 'arrival'
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                      }`}
                    >
                      Chegada
                    </button>
                  </div>
                </div>
                <input
                  type="time"
                  value={time}
                  onChange={(e) => {
                    setTime(e.target.value);
                    setTimeTouched(true);
                  }}
                  aria-label={timeMode === 'arrival' ? 'Horário de chegada (a partir de)' : 'Horário'}
                  aria-required={timeMode === 'arrival'}
                  className={inputClass(timeError)}
                />
                {timeMode === 'arrival' ? (
                  <>
                    {suggestedTime && time === suggestedTime ? (
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        Atendimento por ordem de chegada, a partir desse horário. Sugerido: 10 min depois do último paciente desse médico. Pode trocar.
                      </p>
                    ) : !suggestedTime && doctorId && date && !loadingAgenda ? (
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        Atendimento por ordem de chegada. Digite o primeiro horário do dia: os próximos pacientes entram de 10 em 10 minutos.
                      </p>
                    ) : (
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Atendimento por ordem de chegada, a partir desse horário.</p>
                    )}
                  </>
                ) : (
                  time &&
                  occupiedTimes.includes(time) && (
                    <p className="mt-1 text-xs text-amber-600 dark:text-amber-400 font-medium">
                      ⚠️ Esse médico já tem uma marcação às {time} nesse dia.
                    </p>
                  )
                )}
              </div>
            </div>

            {fetchAgenda && doctorId && date && (
              <div className="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-2.5">
                {loadingAgenda ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">Consultando agenda do médico...</p>
                ) : occupiedTimes.length > 0 ? (
                  <div className="space-y-1">
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 font-mono">
                      Horários já ocupados nesse dia:
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {occupiedTimes.map((hora) => (
                        <span
                          key={hora}
                          className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-mono font-semibold bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800"
                        >
                          {hora}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold">
                    ✓ Nenhum horário ocupado nesse dia pra esse médico.
                  </p>
                )}
              </div>
            )}

            {/* Linha 5 (full width): Observação */}
            <div>
              <label className={labelClass}>Observação (opcional)</label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex: prefere período da tarde, já fez exame antes, alergias..."
                rows={2}
                className={`${inputClass(false)} h-auto py-2 resize-none`}
              />
            </div>
          </div>

          <div className="shrink-0 px-5 sm:px-6 py-3 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col items-end gap-1.5">
            {hasAttemptedSubmit && missingFields.length > 0 && (
              <p className="text-xs text-red-500 dark:text-red-400 font-medium">
                Confira os campos destacados acima antes de continuar.
              </p>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2.5">
              <label className="mr-auto inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-emerald-600"
                  checked={sendToPatient}
                  onChange={(e) => setSendToPatient(e.target.checked)}
                />
                Enviar confirmação ao paciente
              </label>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 text-sm font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors min-h-[44px]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2.5 text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-md shadow-xs hover:shadow-md transition-all active:scale-[0.99] flex items-center gap-2 min-h-[44px]"
              >
                {submitting ? 'Criando...' : 'Confirmar Agendamento'}
              </button>
            </div>
          </div>
          </form>
        )}
      </div>
    </div>
  );
};

