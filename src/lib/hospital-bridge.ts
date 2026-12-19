import { errorSummary } from "@/lib/safe-error";
import "server-only";
import type { BridgeCampaignPatient } from "@/lib/campaign-audience";
import { prisma } from "@/lib/prisma";
import { NoticeError } from "@/lib/notice";
import { decryptToken } from "@/lib/token-crypto";
import type { PlainClinicProcedureItem, PlainAppointment } from "@/lib/serialize";
import { sendWhatsAppMessage, formatToWhatsAppNumber } from "@/lib/whatsapp";
import { buildBridgeConfirmationMessage, UROLASER_RETURN_POLICY_NOTICE } from "@/lib/bridge-confirmation";
import { DEMO_CLINIC_CNPJ } from "@/lib/demo-clinic";
import { demoBridgeResponse } from "@/lib/bi/demo-bridge";

/**
 * Prefixo que marca um id de procedimento/agendamento como vindo do sistema
 * hospitalar de uma clínica (Firebird, via bridge) em vez do catálogo próprio
 * do marketplace — usado pra rotear createAppointment() e pra evitar mandar o
 * link de comprovante (que só existe pra agendamentos do nosso Postgres).
 * Carrega o clinicId embutido pra suportar várias clínicas com bridge ao
 * mesmo tempo sem colidir ids sintéticos entre elas.
 */
const BRIDGE_ID_PREFIX = "bridge:";

type BridgeProcedure = { id: number; codigo: string; nome: string; valor: number };
type BridgeDoctor = { id: number; nome: string; crm: string; especialidade: string | null };
export type BridgeConvenio = { id: number; nome: string };
export type BridgePatient = { id: number; nome: string; cpf: string | null };

async function getBridgeConfig(clinicId: string) {
  const integration = await prisma.hospitalIntegration.findUnique({ where: { clinicId } });
  if (!integration || !integration.active) return null;
  return { apiUrl: integration.apiUrl.replace(/\/$/, ""), apiToken: decryptToken(integration.apiToken) };
}

export function isBridgeId(id: string): boolean {
  return id.startsWith(BRIDGE_ID_PREFIX);
}

/** Extrai o clinicId embutido num id sintético de procedimento/agendamento do bridge. */
export function getBridgeClinicId(id: string): string {
  return id.slice(BRIDGE_ID_PREFIX.length).split(":")[0];
}

function toBridgeProcedureId(clinicId: string, servicoId: number): string {
  return `${BRIDGE_ID_PREFIX}${clinicId}:${servicoId}`;
}

function fromBridgeProcedureId(id: string): number {
  return Number(id.split(":")[2]);
}

/** Diz se a clínica tem integração hospitalar ativa (bridge) — se não, o agendamento
 * cai no catálogo normal do marketplace (ClinicProcedure no Postgres). */
export async function hasHospitalBridgeIntegration(clinicId: string): Promise<boolean> {
  return (await getBridgeConfig(clinicId)) !== null;
}

/** O NUMERO real da marcação no Firebird só existe hoje dentro do texto livre
 * de Appointment.notes ("... — NUMERO Firebird: 35774") — não tem coluna
 * estruturada pra isso ainda. Usado só pra fechar o ciclo de confirmação
 * (ver confirmBridgeAppointment) nos agendamentos que passaram pelo nosso
 * chat; agendamento feito direto na recepção não tem Appointment nosso, então
 * não tem como confirmar de volta no Firebird por essa via ainda. */
export function extractBridgeNumeroFromNotes(notes: string | null): number | null {
  const match = notes?.match(/NUMERO Firebird: (\d+)/);
  return match ? Number(match[1]) : null;
}

/** Marca CONFIRMADO='S' na marcação real do Firebird quando o paciente confirma
 * presença pelo WhatsApp — fecha o ciclo que antes só existia do nosso lado
 * (chat), sem refletir na tela que a recepção usa. Best-effort: chamado com
 * try/catch por quem usa, uma falha aqui (ex: trigger de reserva do Firebird
 * bloqueando o UPDATE — ver nota no bridge) não pode derrubar a confirmação
 * que já é real pro paciente e pra nossa conversa. */
export async function confirmBridgeAppointment(clinicId: string, numero: number): Promise<boolean> {
  const config = await getBridgeConfig(clinicId);
  if (!config) return false;
  const response = await fetch(`${config.apiUrl}/api/agendamentos/${numero}/confirmar`, {
    method: "POST",
    headers: { "x-api-token": config.apiToken },
    signal: AbortSignal.timeout(10000),
  });
  const body = await response.json().catch(() => null);
  return response.ok && Boolean(body?.success);
}

/** Sem convenioId, o bridge usa o Particular por padrão (preço exibido reflete
 * esse convênio até o atendente escolher outro). */
export async function fetchBridgeProcedures(clinicId: string, convenioId?: number): Promise<BridgeProcedure[]> {
  const config = await getBridgeConfig(clinicId);
  if (!config) return [];
  try {
    const url = new URL(`${config.apiUrl}/api/procedimentos`);
    if (convenioId != null) url.searchParams.set("convenio_id", String(convenioId));
    const response = await fetch(url, {
      headers: { "x-api-token": config.apiToken },
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
    });
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

export async function fetchBridgeConvenios(clinicId: string): Promise<BridgeConvenio[]> {
  const config = await getBridgeConfig(clinicId);
  if (!config) return [];
  try {
    const response = await fetch(`${config.apiUrl}/api/convenios`, {
      headers: { "x-api-token": config.apiToken },
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
    });
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

export async function fetchBridgeDoctors(clinicId: string): Promise<BridgeDoctor[]> {
  const config = await getBridgeConfig(clinicId);
  if (!config) return [];
  try {
    const response = await fetch(`${config.apiUrl}/api/medicos`, {
      headers: { "x-api-token": config.apiToken },
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
    });
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

/** Busca paciente já cadastrado no sistema hospitalar por nome — deixa o atendente
 * reaproveitar um cadastro existente (evita duplicar paciente de retorno) em vez de
 * sempre criar um novo. Exige 2+ caracteres porque o bridge também exige isso e devolve
 * lista vazia antes disso, pra não escanear a tabela toda a cada tecla digitada. */
export async function fetchBridgePatients(clinicId: string, query: string): Promise<BridgePatient[]> {
  const config = await getBridgeConfig(clinicId);
  if (!config || query.trim().length < 2) return [];
  try {
    const url = new URL(`${config.apiUrl}/api/pacientes`);
    url.searchParams.set("q", query.trim());
    const response = await fetch(url, {
      headers: { "x-api-token": config.apiToken },
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
    });
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

/** Horários já ocupados de um médico num dia, direto do sistema da clínica —
 * pra atendente ver a agenda antes de marcar, em vez de digitar um horário às
 * cegas. Ver comentário do endpoint no bridge: conta qualquer marcação
 * existente como ocupada, sem distinguir cancelada de confirmada. */
export async function fetchBridgeAgenda(clinicId: string, medicoId: number, date: string): Promise<string[]> {
  const config = await getBridgeConfig(clinicId);
  if (!config) return [];
  try {
    const response = await fetch(
      `${config.apiUrl}/api/agenda?medico_id=${encodeURIComponent(medicoId)}&data=${encodeURIComponent(date)}`,
      {
        headers: { "x-api-token": config.apiToken },
        signal: AbortSignal.timeout(10000),
        cache: "no-store",
      }
    );
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data?.horariosOcupados) ? data.horariosOcupados : [];
  } catch {
    return [];
  }
}

export type BridgeDailyAppointment = {
  numero: number;
  paciente: string;
  telefone: string;
  hora: string | null;
  procedimento: string | null;
  medico: string | null;
};

/** Agenda completa de um dia (todos os médicos), só quem tem telefone achado no
 * Firebird — usada pro lembrete D-1 automático (ver src/lib/bridge-reminders.ts). */
export async function fetchBridgeDailyAgenda(clinicId: string, date: string): Promise<BridgeDailyAppointment[]> {
  const config = await getBridgeConfig(clinicId);
  if (!config) return [];
  try {
    const url = new URL(`${config.apiUrl}/api/agenda-do-dia`);
    url.searchParams.set("data", date);
    const response = await fetch(url, {
      headers: { "x-api-token": config.apiToken },
      signal: AbortSignal.timeout(15000),
      cache: "no-store",
    });
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data?.agendamentos) ? data.agendamentos : [];
  } catch {
    return [];
  }
}

/** Igual a fetchBridgeDailyAgenda, mas distingue "dia vazio" ([]) de "não deu pra ler a
 * ponte" (null) — a Agenda precisa avisar quando o computador da clínica está fora, em
 * vez de mostrar um dia vazio enganoso. `null` também se a clínica não tem ponte. */
export async function fetchBridgeDailyAgendaOrNull(clinicId: string, date: string): Promise<BridgeDailyAppointment[] | null> {
  const config = await getBridgeConfig(clinicId);
  if (!config) return null;
  try {
    const url = new URL(`${config.apiUrl}/api/agenda-do-dia`);
    url.searchParams.set("data", date);
    const response = await fetch(url, {
      headers: { "x-api-token": config.apiToken },
      signal: AbortSignal.timeout(15000),
      cache: "no-store",
    });
    if (!response.ok) return null;
    const data = await response.json();
    return Array.isArray(data?.agendamentos) ? data.agendamentos : null;
  } catch {
    return null;
  }
}

/** Confere se um NUMERO continua de pé na agenda do Firebird pro dia dele — usado
 * depois de criar/confirmar um agendamento pra pegar o caso em que o bridge
 * respondeu sucesso mas o registro não sobrevive de verdade (visto na prática na
 * Urolaser: confirmar via WhatsApp aciona um UPDATE em MARCACAO que os triggers de
 * reserva de horário deles interceptam e corrompem — ver risco documentado no
 * index.js do bridge). `false` cobre tanto "sumiu mesmo" quanto "não deu pra
 * checar" (erro de rede) — quem chama decide o que fazer, mas em ambos os casos
 * o certo é desconfiar e avisar alguém, não assumir sucesso. */
export async function verifyBridgeAppointmentPersisted(
  clinicId: string,
  dateIso: string,
  numero: number
): Promise<boolean> {
  const agenda = await fetchBridgeDailyAgenda(clinicId, dateIso);
  return agenda.some((item) => item.numero === numero);
}

export function adaptBridgeProcedureToPlainItem(clinicId: string, proc: BridgeProcedure): PlainClinicProcedureItem {
  const now = new Date();
  const id = toBridgeProcedureId(clinicId, proc.id);
  return {
    id,
    clinicId,
    procedureId: id,
    price: proc.valor,
    promotionalPrice: null,
    requiresAppointment: true,
    appointmentType: "SCHEDULED",
    procedure: {
      id,
      specialtyId: null,
      name: proc.nome,
      category: "CONSULTATION",
      tussCode: proc.codigo,
      description: null,
      preparationInstructions: null,
      createdAt: now,
      updatedAt: now,
    },
  };
}

/** Grava a marcação real no Firebird da clínica via bridge (POST, só cria — nunca atualiza/apaga nada existente). */
export async function createBridgeAppointment(
  clinicId: string,
  input: {
    patientName: string;
    /** Opcional a pedido da Santa Clara — nem sempre o atendente consegue o CPF pelo
     * WhatsApp, e travar o agendamento por isso trazia mais problema que benefício. */
    patientCpf?: string;
    patientPhone: string;
    clinicProcedureId: string;
    date: string;
    timeSlot?: string;
    /** Ordem de chegada: o horário é só "a partir de" (vai assim na confirmação ao paciente). */
    arrivalOrder?: boolean;
    medicoId?: string;
    /** Paciente já cadastrado, escolhido via busca (fetchBridgePatients) — reaproveita
     * o cadastro em vez de criar um novo/depender do CPF pra achar o existente. */
    patientId?: string;
    /** Sem escolha do atendente, o bridge usa o Particular por padrão. */
    convenioId?: string;
    /** Observação livre do atendente (ex: "prefere período da tarde", "já fez
     * exame X antes") — vai pro espelho no Postgres sempre; pro Firebird da
     * clínica só se o bridge dela já aceitar o campo `observacao` (Urolaser
     * aceita, ver index.js do bridge; extra ignorado pelas que ainda não). */
    notes?: string;
  }
): Promise<PlainAppointment> {
  const config = await getBridgeConfig(clinicId);
  if (!config) throw new NoticeError("Integração hospitalar não está configurada para esta clínica.");

  const servicoId = fromBridgeProcedureId(input.clinicProcedureId);
  const convenioId = input.convenioId ? Number(input.convenioId) : undefined;
  const procedures = await fetchBridgeProcedures(clinicId, convenioId);
  const procedure = procedures.find((p) => p.id === servicoId);
  if (!procedure) throw new NoticeError("Procedimento não encontrado no sistema da clínica.");

  // Sem resposta não quer dizer que não gravou: o tempo pode ter acabado depois do INSERT.
  // Por isso o aviso manda conferir a Agenda antes de repetir (evita marcação em dobro).
  let response: Response;
  try {
    response = await fetch(`${config.apiUrl}/api/agendamentos`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-token": config.apiToken },
      body: JSON.stringify({
        paciente_nome: input.patientName,
        paciente_cpf: input.patientCpf,
        paciente_id: input.patientId ? Number(input.patientId) : undefined,
        paciente_celular: input.patientPhone,
        servico_id: servicoId,
        medico_id: input.medicoId ? Number(input.medicoId) : undefined,
        convenio_id: convenioId,
        data: input.date,
        hora: input.timeSlot || undefined,
        observacao: input.notes || undefined,
      }),
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    console.error("Agendamento na ponte sem resposta:", errorSummary(error));
    throw new NoticeError("O sistema da clínica não respondeu. Confira na Agenda se a marcação entrou antes de tentar de novo.");
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.success) {
    throw new NoticeError(body?.message || `Não foi possível registrar o agendamento (HTTP ${response.status}).`);
  }

  const clinic = await prisma.clinic.findUnique({ where: { id: clinicId } });
  if (!clinic) throw new Error("Clínica com integração hospitalar não encontrada.");

  // Confirmação automática — antes disso não existia nenhuma mensagem pro
  // agendamento feito pelo bridge (createAppointment não chama
  // sendAppointmentConfirmation nesse caminho, ela é só pro marketplace), e as
  // atendentes digitavam esse texto na mão a cada vez. Busca o nome do médico
  // à parte (o bridge só devolve o id na resposta do POST). Com `await` (não
  // fire-and-forget): testado em produção e confirmado que, sem esperar, a
  // função serverless da Vercel pode encerrar antes do envio terminar — o
  // agendamento gravava certinho no Firebird, mas a mensagem nunca saía.
  // Em try/catch isolado: o agendamento já é real a essa altura, uma falha só
  // no envio da confirmação não pode derrubar a resposta de sucesso.
  // Fora do try/catch de baixo (que só cobre o envio da confirmação) porque o
  // espelho no Postgres, mais abaixo, também precisa desse nome — sem isso o
  // aviso de remarcação em massa (getDistinctDoctorNames) nunca via nada pra
  // clínicas que só agendam pelo bridge (bug real: "não tá puxando o médico").
  let doctorName: string | null = null;
  try {
    const doctors = input.medicoId ? await fetchBridgeDoctors(clinicId) : [];
    const doctor = doctors.find((d) => String(d.id) === String(input.medicoId));
    doctorName = doctor?.nome ?? null;
    const [year, month, day] = input.date.split("-");
    const messageText = buildBridgeConfirmationMessage({
      patientName: input.patientName,
      doctorName: doctor?.nome ?? null,
      dateFormatted: `${day}/${month}/${year}`,
      time: input.timeSlot || null,
      byArrivalOrder: input.arrivalOrder,
      policyNotice: clinic.tradeName.includes("Urolaser") ? UROLASER_RETURN_POLICY_NOTICE : undefined,
    });
    await sendWhatsAppMessage(input.patientPhone, messageText, "appointment.bridge_confirmation", clinicId);

    // Espelha a mensagem na plataforma — sem isso, o texto real só aparecia no
    // WhatsApp do paciente, nunca na tela da atendente (mesmo bug já corrigido em
    // outras mensagens deste arquivo, ver bridge_confirmation_followup/reschedule_ack
    // logo abaixo — só faltava consertar essa, a primeira do fluxo).
    const phone = formatToWhatsAppNumber(input.patientPhone);
    let contact = await prisma.contact.findUnique({ where: { phone } });
    if (!contact) {
      contact = await prisma.contact.create({ data: { name: input.patientName, phone } });
    }
    let conversation = await prisma.conversation.findFirst({ where: { clinicId, contactId: contact.id } });
    if (!conversation) {
      conversation = await prisma.conversation.create({
        data: { clinicId, contactId: contact.id, status: "OPEN", lastMessageAt: new Date(), tags: ["✅ Agendado"] },
      });
    }
    await prisma.message.create({
      data: { conversationId: conversation.id, direction: "OUTBOUND", content: messageText, status: "DELIVERED" },
    });
    await prisma.conversation.update({ where: { id: conversation.id }, data: { lastMessageAt: new Date() } });
  } catch (error) {
    console.error("Falha ao enviar confirmação do agendamento (bridge):", errorSummary(error));
  }

  // Confere se o agendamento sobreviveu no Firebird — na criação isso normalmente é
  // confiável (o bridge só faz INSERT aqui, e os triggers de reserva de horário só
  // disparam em UPDATE, ver risco documentado no index.js do bridge da Urolaser),
  // mas serve de rede de segurança caso mude. Não bloqueia o fluxo (o paciente já
  // recebeu a confirmação acima) nem cria conversa do zero só pra isso — só avisa
  // numa conversa que já exista.
  try {
    const numero = body?.numero;
    if (numero) {
      const persisted = await verifyBridgeAppointmentPersisted(clinicId, input.date, numero);
      if (!persisted) {
        const phone = formatToWhatsAppNumber(input.patientPhone);
        const contact = await prisma.contact.findUnique({ where: { phone } });
        const conversation = contact
          ? await prisma.conversation.findFirst({ where: { clinicId, contactId: contact.id } })
          : null;
        if (conversation) {
          await prisma.message.create({
            data: {
              conversationId: conversation.id,
              direction: "OUTBOUND",
              type: "INTERNAL_NOTE",
              content: `⚠️ ATENÇÃO: o paciente ${input.patientName} recebeu confirmação de agendamento (NUMERO ${numero}), mas ele não aparece na agenda do sistema da clínica. Confirme manualmente com a recepção.`,
              status: "SENT",
            },
          });
        }
      }
    }
  } catch (error) {
    console.error("Falha ao conferir persistência do agendamento recém-criado (bridge):", errorSummary(error));
  }

  // Espelha o agendamento (já real no Firebird a essa altura) num Appointment de
  // verdade no nosso Postgres — só pra relatório (getFinancialReport etc já
  // contam qualquer Appointment, sem filtro especial). Não usa esse id como
  // retorno da função: o id sintético "bridge:..." abaixo continua sendo o que
  // o front usa pra saber que não existe guia/QR Code pra esse agendamento.
  // Em try/catch isolado: o agendamento no Firebird já aconteceu de verdade a essa
  // altura, então uma falha aqui (só espelho pra relatório) não pode derrubar a
  // resposta de sucesso pro atendente.
  try {
    const dbProcedureName = `${procedure.nome} — ${clinic.tradeName} (Bridge)`;
    const dbProcedure = await prisma.procedure.upsert({
      where: { name: dbProcedureName },
      create: { name: dbProcedureName, category: "CONSULTATION", tussCode: procedure.codigo },
      update: { tussCode: procedure.codigo },
    });
    const dbClinicProcedure = await prisma.clinicProcedure.upsert({
      where: { clinicId_procedureId: { clinicId, procedureId: dbProcedure.id } },
      create: {
        clinicId,
        procedureId: dbProcedure.id,
        price: procedure.valor,
        requiresAppointment: true,
        appointmentType: "SCHEDULED",
      },
      update: { price: procedure.valor },
    });
    await prisma.appointment.create({
      data: {
        patientName: input.patientName,
        patientPhone: input.patientPhone,
        patientCpf: input.patientCpf ?? "",
        clinicProcedureId: dbClinicProcedure.id,
        date: new Date(`${input.date}T00:00:00Z`),
        timeSlot: input.timeSlot || null,
        status: "CONFIRMED",
        doctorName,
        notes: input.notes
          ? `Agendado via bridge ${clinic.tradeName} — NUMERO Firebird: ${body?.numero ?? "?"}\n\n${input.notes}`
          : `Agendado via bridge ${clinic.tradeName} — NUMERO Firebird: ${body?.numero ?? "?"}`,
      },
    });
  } catch (error) {
    console.error("Falha ao espelhar agendamento do bridge no Postgres (só relatório):", errorSummary(error));
  }

  const now = new Date();
  const procedureId = toBridgeProcedureId(clinicId, servicoId);
  const appointmentId = `${BRIDGE_ID_PREFIX}${clinicId}:${Date.now()}`;

  return {
    id: appointmentId,
    patientName: input.patientName,
    patientCpf: input.patientCpf ?? "",
    patientPhone: input.patientPhone,
    clinicProcedureId: procedureId,
    date: new Date(`${input.date}T00:00:00Z`),
    timeSlot: input.timeSlot || null,
    status: "PENDING",
    paymentMethod: null,
    notes: null,
    doctorName,
    affiliateId: null,
    affiliateCommission: null,
    commissionReleased: false,
    reminderSentAt: null,
    reminderStatus: "PENDING",
    createdAt: now,
    updatedAt: now,
    clinicProcedure: {
      id: procedureId,
      clinicId,
      procedureId,
      requiresAppointment: true,
      appointmentType: "SCHEDULED",
      price: procedure.valor,
      promotionalPrice: null,
      clinic: { ...clinic, commissionRate: Number(clinic.commissionRate) },
      procedure: {
        id: procedureId,
        specialtyId: null,
        name: procedure.nome,
        category: "CONSULTATION",
        tussCode: procedure.codigo,
        description: null,
        preparationInstructions: null,
        createdAt: now,
        updatedAt: now,
      },
    },
  };
}

/** Pacientes com marcação a partir de `desde` (AAAA-MM-DD), opcionalmente por sexo —
 * público de campanha (ver buildCampaignAudience em campaign-audience.ts). Diferente das
 * outras funções daqui, LANÇA erro com a mensagem real: a tela de prévia precisa dizer
 * por que não veio lista (bridge fora do ar, versão antiga sem o endpoint, coluna que
 * não existe no Firebird dessa clínica…), em vez de mostrar "0 pacientes". */
export async function fetchBridgeCampaignPatients(
  clinicId: string,
  filters: { sexo?: "F" | "M"; desde: string }
): Promise<{ patients: BridgeCampaignPatient[]; futurePhones: string[] }> {
  const config = await getBridgeConfig(clinicId);
  if (!config) throw new Error("Esta clínica não tem integração com o sistema hospitalar ativa.");
  const url = new URL(`${config.apiUrl}/api/pacientes-campanha`);
  url.searchParams.set("desde", filters.desde);
  if (filters.sexo) url.searchParams.set("sexo", filters.sexo);

  let response: Response;
  try {
    response = await fetch(url, { headers: { "x-api-token": config.apiToken }, signal: AbortSignal.timeout(60000), cache: "no-store" });
  } catch {
    throw new Error("O sistema da clínica não respondeu (bridge fora do ar ou lento). Tente de novo em instantes.");
  }
  if (response.status === 404) {
    throw new Error("O bridge desta clínica ainda está na versão antiga — atualize o index.js e reinicie o pm2.");
  }
  const data = (await response.json().catch(() => null)) as
    | { pacientes?: BridgeCampaignPatient[]; telefonesComMarcacaoFutura?: string[]; error?: string; detalhe?: string }
    | null;
  if (!response.ok || !Array.isArray(data?.pacientes)) {
    throw new Error(`Erro do sistema da clínica: ${data?.detalhe ?? data?.error ?? `HTTP ${response.status}`}`);
  }
  // telefonesComMarcacaoFutura só existe no bridge de 01/11/2026 em diante.
  return { patients: data.pacientes, futurePhones: data.telefonesComMarcacaoFutura ?? [] };
}

/** Painel do dono (Etapa 5.2): resumos só leitura dos bancos FINANCEIRO e ALMOXA da clínica.
 * "unavailable" = ponte antiga (404) ou caminho do banco não configurado (501). */
export type BridgeFinanceSide = { emitido: number; titulos: number; baixado: number; vencidoEmAberto: number; titulosVencidos: number };
export type BridgeFinanceSummary = {
  inicio: string;
  fim: string;
  receber: BridgeFinanceSide;
  pagar: BridgeFinanceSide;
  planoDeContas: { tipo: string; conta: string; total: number }[];
  ultimaBaixa: string | null;
  ultimoMovimento: string | null;
};
export type BridgeStockSummary = {
  locais: { local: string; produtosComSaldo: number }[];
  consumo: { qtd30: number; qtd90: number; produtos90: number };
  maisUsados30: { produto: string; qtd: number }[];
  paradosSemSaida180: number;
  comprasPorMes: { mes: string; notas: number; total: number }[];
};
type OwnerResult<T> = { ok: true; data: T } | { ok: false; reason: "unavailable" | "error" };

async function fetchOwnerEndpoint<T>(clinicId: string, path: string): Promise<OwnerResult<T>> {
  const config = await getBridgeConfig(clinicId);
  if (!config) {
    // Clínica de demonstração (vídeos): números fictícios no formato da ponte.
    const clinic = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { cnpj: true } });
    if (clinic?.cnpj === DEMO_CLINIC_CNPJ) {
      const data = demoBridgeResponse(path, new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10));
      if (data) return { ok: true, data: data as T };
    }
    return { ok: false, reason: "unavailable" };
  }
  try {
    const response = await fetch(`${config.apiUrl}${path}`, {
      headers: { "x-api-token": config.apiToken },
      signal: AbortSignal.timeout(25000),
      cache: "no-store",
    });
    if (response.status === 404 || response.status === 501) return { ok: false, reason: "unavailable" };
    if (!response.ok) return { ok: false, reason: "error" };
    return { ok: true, data: (await response.json()) as T };
  } catch {
    return { ok: false, reason: "error" };
  }
}

export function fetchBridgeFinanceSummary(clinicId: string, inicio: string, fim: string) {
  return fetchOwnerEndpoint<BridgeFinanceSummary>(
    clinicId,
    `/api/financeiro/resumo?inicio=${encodeURIComponent(inicio)}&fim=${encodeURIComponent(fim)}`
  );
}

/** Módulo financeiro (29/11/2026): saldo em aberto por vencimento, para idade dos vencidos e
 * projeção de caixa. Linhas [vencimento, "R"|"P", saldo em reais, títulos]; quem converte e
 * valida é src/lib/fin/open-items.ts. */
export type BridgeOpenItems = { desde: string; ate: string; abertos: unknown[]; ultimaBaixa: string | null };

export function fetchBridgeOpenItems(clinicId: string, desde: string, ate: string) {
  const q = new URLSearchParams({ desde, ate });
  return fetchOwnerEndpoint<BridgeOpenItems>(clinicId, `/api/financeiro/abertos?${q}`);
}

/** DRE (29/11/2026): total do período por conta do plano de contas da clínica.
 * Linhas [id, nome, "R"|"P", total em reais]; quem valida é src/lib/fin/dre.ts. */
export type BridgeDreLines = { inicio: string; fim: string; criterio: string; linhas: unknown[] };

export function fetchBridgeDreLines(clinicId: string, inicio: string, fim: string) {
  const q = new URLSearchParams({ inicio, fim });
  return fetchOwnerEndpoint<BridgeDreLines>(clinicId, `/api/financeiro/dre?${q}`);
}

export function fetchBridgeStockSummary(clinicId: string) {
  return fetchOwnerEndpoint<BridgeStockSummary>(clinicId, "/api/estoque/resumo");
}

/** BI › Faturamento (09/11/2026): peças separadas, quem compõe o total é src/lib/bi/billing.ts. */
export type BridgeBiBilling = {
  fonte: string;
  inicio: string;
  fim: string;
  geradoEm: string;
  ultimaGuia: string | null;
  convenios: Record<string, string>;
  /** [AAAA-MM-DD, id do convênio, valor] */
  guias: [string, string, number][];
  internacoes: { qtd: number; valor: number; qtdCasada: number; valorCasado: number };
  recibos: { qtd: number; valor: number; valorComGuia: number };
  tendencia: { mes: string; qtd: number; valor: number }[];
  medicos: { medico: string; procedimentos: number; total: number }[];
  valorComMedico: number;
  datasInvalidas: number;
};

export function fetchBridgeBiBilling(clinicId: string, inicio: string, fim: string, tendenciaDesde: string) {
  const q = new URLSearchParams({ inicio, fim, tendenciaDesde });
  return fetchOwnerEndpoint<BridgeBiBilling>(clinicId, `/api/bi/faturamento?${q}`);
}

/** Glosa, atraso e guia não enviada (10/12/2026): lotes de convênio, guias sem lote e chegada sem
 * guia. Linhas cruas; quem valida e calcula é src/lib/fin/convenios.ts. */
export function fetchBridgeConvenioLots(clinicId: string, desde: string) {
  return fetchOwnerEndpoint<unknown>(clinicId, `/api/faturamento/convenios?${new URLSearchParams({ desde })}`);
}
