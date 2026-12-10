/** Relatórios › Caminho do dinheiro: o funil do mês da campanha ao resultado, com as goteiras
 * (perdas) em R$ e as 3 maiores no topo. Puro — testado em money-funnel.test.ts; as consultas
 * ficam na action. `null` numa fonte = indisponível (sem ponte, sem Financeiro): só aquela
 * etapa vira "sem dado". Plano em docs/plano-tela-funil.md. */
import { formatBRL } from "@/lib/fin/money";

export type MoneyFunnelInput = {
  /** Ticket médio de consulta, em centavos. Sem ticket as goteiras estimadas ficam só na contagem. */
  ticketCentavos: number | null;
  /** anuncios = soma das contas de anúncio ligadas (últimos 30 dias, como a API guarda). */
  marketing: { leads: number; investimentoCentavos: number | null; anuncios?: { impressoes: number; cliques: number; gastoCentavos: number } | null } | null;
  atendimento: { conversas: number; atendidas: number; comDesfecho: number; agendaram: number; perdidos: number; semDesfecho: number } | null;
  agenda: { agendados: number; confirmados: number; presentes: number; faltas: number } | null;
  /** Funil clínico (clinical-indication.ts). null = a clínica ainda não anotou nenhuma indicação. */
  consultorio: {
    consultas: number;
    comIndicacao: number;
    comRealizada: number;
    /** Todas as abertas há 30 dias ou mais (não só do mês): é o que está vazando agora. */
    abertas30: { quantidade: number; valorCentavos: number | null; comValor: number };
  } | null;
  /** notas/recebido null = não lançado no Financeiro (sem nota ou sem extrato no mês) — não é zero. */
  financeiro: { faturadoCentavos: number; notasCentavos: number | null; recebidoCentavos: number | null } | null;
  /** Lotes e guias de convênio pela ponte (src/lib/fin/convenios.ts). Ausente/null = não medido.
   * Atraso e guias não enviadas são o estoque de hoje; a glosa é a do mês. */
  convenios?: { atrasado30Centavos: number; naoEnviadas: number; naoEnviadasCentavos: number; perdaNoMesCentavos: number } | null;
  /** Da DRE do mês. */
  resultado: { receitaCentavos: number; resultadoCentavos: number } | null;
};

export type EtapaKey = "marketing" | "atendimento" | "agenda" | "consultorio" | "financeiro" | "resultado";

export type Goteira = {
  key: string;
  etapa: EtapaKey;
  label: string;
  quantidade: number | null;
  valorCentavos: number | null;
  /** true = contagem × ticket médio; false = valor real do período. */
  estimativa: boolean;
  /** A conta à vista ("12 × R$ 250,00"); null quando não há conta a mostrar. */
  conta: string | null;
  acaoHref: string;
  acaoLabel: string;
};

export type Passo = { label: string; valor: number; /** % sobre o passo anterior; null no 1º ou se o anterior for 0. */ taxa: number | null; dinheiro?: boolean };
export type Indicador = { label: string; valorCentavos: number | null };

export type Etapa = {
  key: EtapaKey;
  titulo: string;
  estado: "ok" | "sem_dado";
  passos: Passo[];
  indicadores: Indicador[];
  goteiras: Goteira[];
  /** O que esta etapa ainda não mede (cartão cinza, nunca zero). */
  naoMedido: string[];
};

const TITULOS: Record<EtapaKey, string> = {
  marketing: "Marketing",
  atendimento: "Atendimento",
  agenda: "Agenda e recepção",
  consultorio: "Consultório",
  financeiro: "Financeiro",
  resultado: "Resultado",
};

const NAO_MEDIDO: Partial<Record<EtapaKey, string[]>> = {
  marketing: ["Impressões, cliques e CTR dos anúncios"],
  consultorio: ["Indicações de exame, procedimento e cirurgia: a recepção ainda não anotou nenhuma na Agenda"],
  financeiro: ["Glosa dos convênios"],
};

const round1 = (n: number) => Math.round(n * 10) / 10;
const taxa = (parte: number, total: number) => (total > 0 ? round1((parte / total) * 100) : null);

function passos(itens: [string, number][], dinheiro = false): Passo[] {
  return itens.map(([label, valor], i) => ({ label, valor, taxa: i === 0 ? null : taxa(valor, itens[i - 1][1]), ...(dinheiro ? { dinheiro } : {}) }));
}

function estimada(
  ticket: number | null,
  g: Omit<Goteira, "valorCentavos" | "estimativa" | "conta" | "quantidade"> & { quantidade: number },
): Goteira[] {
  if (g.quantidade <= 0) return [];
  return [
    {
      ...g,
      valorCentavos: ticket === null ? null : g.quantidade * ticket,
      estimativa: true,
      conta: ticket === null ? null : `${g.quantidade} × ${formatBRL(ticket)}`,
    },
  ];
}

function goteirasConvenio(cv: MoneyFunnelInput["convenios"]): Goteira[] {
  if (!cv) return [];
  const g = (key: string, label: string, valorCentavos: number, quantidade: number | null = null): Goteira[] =>
    valorCentavos > 0
      ? [{ key, etapa: "financeiro", label, quantidade, valorCentavos, estimativa: false, conta: quantidade ? `${quantidade} guias sem lote há mais de 45 dias` : null, acaoHref: "/clinic/financeiro?aba=convenios", acaoLabel: "Abrir Convênios" }]
      : [];
  return [
    ...g("convenio_atrasado", "Convênio atrasado há mais de 30 dias (hoje)", cv.atrasado30Centavos),
    ...g("guia_nao_enviada", "Guia de convênio que não foi enviada (hoje)", cv.naoEnviadasCentavos, cv.naoEnviadas),
    ...g("glosa_mes", "Glosa e pago a menos no mês", cv.perdaNoMesCentavos),
  ];
}

export function buildMoneyFunnel(i: MoneyFunnelInput) {
  const t = i.ticketCentavos;
  const etapa = (key: EtapaKey, temDado: boolean, corpo: () => Partial<Pick<Etapa, "passos" | "indicadores" | "goteiras" | "naoMedido">>): Etapa => ({
    key,
    titulo: TITULOS[key],
    estado: temDado ? "ok" : "sem_dado",
    passos: [],
    indicadores: [],
    goteiras: [],
    naoMedido: NAO_MEDIDO[key] ?? [],
    ...(temDado ? corpo() : {}),
  });

  const m = i.marketing;
  const a = i.atendimento;
  const ag = i.agenda;
  const c = i.consultorio;
  const f = i.financeiro;
  const r = i.resultado;
  const cv = i.convenios ?? null;

  const etapas: Etapa[] = [
    etapa("marketing", !!m, () => {
      const ad = m!.anuncios;
      return {
        // Leads são do mês e os anúncios dos últimos 30 dias: sem taxa entre as duas janelas.
        passos: ad
          ? [
              ...passos([["Impressões (últimos 30 dias)", ad.impressoes], ["Cliques (últimos 30 dias)", ad.cliques]]),
              { label: "Leads", valor: m!.leads, taxa: null },
            ]
          : passos([["Leads", m!.leads]]),
        indicadores: [
          { label: "Investimento lançado", valorCentavos: m!.investimentoCentavos },
          { label: "Custo por lead", valorCentavos: m!.investimentoCentavos !== null && m!.leads > 0 ? Math.round(m!.investimentoCentavos / m!.leads) : null },
          ...(ad
            ? [
                { label: "Gasto nos anúncios (últimos 30 dias)", valorCentavos: ad.gastoCentavos },
                { label: "Custo por clique", valorCentavos: ad.cliques > 0 ? Math.round(ad.gastoCentavos / ad.cliques) : null },
              ]
            : []),
        ],
        ...(ad ? { naoMedido: [] } : {}),
      };
    }),
    etapa("atendimento", !!a, () => ({
      passos: passos([
        ["Conversas", a!.conversas],
        ["Atendidas", a!.atendidas],
        ["Com desfecho", a!.comDesfecho],
        ["Agendaram", a!.agendaram],
      ]),
      goteiras: estimada(t, {
        key: "conversa_sem_agenda",
        etapa: "atendimento",
        label: "Conversas que não viraram agendamento",
        quantidade: a!.perdidos + a!.semDesfecho,
        acaoHref: "/clinic/esperando",
        acaoLabel: "Ver quem está esperando",
      }),
    })),
    etapa("agenda", !!ag, () => ({
      passos: passos([
        ["Agendados", ag!.agendados],
        ["Confirmados", ag!.confirmados],
        // Sem nenhuma chegada marcada a presença não foi medida: 0% assustaria à toa.
        ...(ag!.presentes > 0 ? ([["Presentes", ag!.presentes]] as [string, number][]) : []),
      ]),
      ...(ag!.presentes === 0 && ag!.agendados > 0 ? { naoMedido: ["Presença: a recepção não marcou chegada na Agenda neste período"] } : {}),
      goteiras: estimada(t, {
        key: "faltas",
        etapa: "agenda",
        label: "Faltas",
        quantidade: ag!.faltas,
        acaoHref: "/clinic/disparos",
        acaoLabel: "Disparos › Automações (faltosos)",
      }),
    })),
    etapa("consultorio", !!c, () => {
      // Menos consultas atendidas que consultas com indicação = a recepção não marcou Atendido
      // em todas: a primeira linha não foi medida (e a taxa passaria de 100%).
      const consultasMedidas = c!.consultas >= c!.comIndicacao;
      const ab = c!.abertas30;
      return {
        passos: passos([
          ...(consultasMedidas ? ([["Consultas atendidas", c!.consultas]] as [string, number][]) : []),
          ["Saíram com indicação", c!.comIndicacao],
          ["Fizeram o indicado", c!.comRealizada],
        ]),
        naoMedido: consultasMedidas ? [] : ["Consultas atendidas: a recepção não marcou Atendido na Agenda em todas"],
        // Valor = o que a recepção informou; o ticket médio é de consulta e não serve para cirurgia.
        goteiras:
          ab.quantidade > 0
            ? [
                {
                  key: "indicacao_aberta",
                  etapa: "consultorio",
                  label: "Indicações em aberto há 30 dias ou mais",
                  quantidade: ab.quantidade,
                  valorCentavos: ab.valorCentavos,
                  estimativa: false, // valor informado pela recepção, não o ticket médio
                  conta:
                    ab.valorCentavos === null
                      ? "Sem valor informado"
                      : `${ab.quantidade} indicaç${ab.quantidade === 1 ? "ão" : "ões"} · valor informado em ${ab.comValor}`,
                  acaoHref: "/clinic/indicacoes",
                  acaoLabel: "Abrir Indicações em aberto",
                },
              ]
            : [],
      };
    }),
    etapa("financeiro", !!f || !!cv, () => {
      const conv = goteirasConvenio(cv);
      if (!f) return { naoMedido: [], goteiras: conv };
      const rec = f!.recebidoCentavos;
      const naoRecebido = rec === null ? 0 : f!.faturadoCentavos - rec;
      const itens: [string, number][] = [["Faturado", f!.faturadoCentavos]];
      if (f!.notasCentavos !== null) itens.push(["Com nota", f!.notasCentavos]);
      if (rec !== null) itens.push(["Entrou no banco", rec]);
      return {
        passos: passos(itens, true),
        naoMedido: [
          ...(f!.notasCentavos === null ? ["Notas fiscais do mês não lançadas"] : []),
          ...(rec === null ? ["Entrada no banco: extrato do mês não importado"] : []),
          ...(cv ? [] : (NAO_MEDIDO.financeiro ?? [])),
        ],
        goteiras:
          rec !== null && naoRecebido > 0
            ? [
                {
                  key: "nao_recebido",
                  etapa: "financeiro",
                  label: "Faturado que não entrou no banco",
                  quantidade: null,
                  valorCentavos: naoRecebido,
                  estimativa: false,
                  conta: `${formatBRL(f!.faturadoCentavos)} − ${formatBRL(rec)}`,
                  acaoHref: "/clinic/financeiro?aba=cruzamento",
                  acaoLabel: "Abrir o Cruzamento",
                },
                ...conv,
              ]
            : conv,
      };
    }),
    etapa("resultado", !!r, () => ({
      indicadores: [
        { label: "Receita", valorCentavos: r!.receitaCentavos },
        { label: "Custos e despesas", valorCentavos: r!.receitaCentavos - r!.resultadoCentavos },
        { label: "Resultado", valorCentavos: r!.resultadoCentavos },
      ],
    })),
  ];

  const ondeAgir = etapas
    .flatMap((e) => e.goteiras)
    .filter((g): g is Goteira & { valorCentavos: number } => g.valorCentavos !== null && g.valorCentavos > 0)
    .sort((x, y) => y.valorCentavos - x.valorCentavos)
    .slice(0, 3);

  return { etapas, ondeAgir, semTicket: t === null };
}

export type MoneyFunnel = ReturnType<typeof buildMoneyFunnel>;

const PRESENTE = new Set(["IN_SERVICE", "IN_ROOM", "COMPLETED"]);

/** Agenda do período (ponte + Conecta, status já resolvido) → passos da etapa 3. Confirmados
 * inclui quem veio sem confirmar, para o funil não passar de 100%. Faltas = marcadas pela recepção. */
export function countAgendaForFunnel(items: { status: string }[]) {
  let confirmados = 0;
  let presentes = 0;
  let faltas = 0;
  for (const { status } of items) {
    if (PRESENTE.has(status)) presentes++;
    if (status === "CONFIRMED" || PRESENTE.has(status)) confirmados++;
    if (status === "NO_SHOW") faltas++;
  }
  return { agendados: items.length, confirmados, presentes, faltas };
}

export type FunnelPeriod = "mes" | "mes-anterior";

/** Este mês (dia 1 → hoje) ou o mês passado inteiro, em dias AAAA-MM-DD de Brasília. */
export function funnelMonthRange(period: FunnelPeriod, today: string) {
  const [y, m] = today.split("-").map(Number);
  if (period === "mes") return { month: today.slice(0, 7), from: `${today.slice(0, 7)}-01`, to: today };
  const prev = new Date(Date.UTC(y, m - 2, 1));
  const month = prev.toISOString().slice(0, 7);
  const lastDay = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
  return { month, from: `${month}-01`, to: `${month}-${String(lastDay).padStart(2, "0")}` };
}
