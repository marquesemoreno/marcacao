# Plano — Tela "Caminho do dinheiro" (funil ponta a ponta)

09/12/2026 · status: **aguardando aprovação**

## O que é

Nova aba **Relatórios › Caminho do dinheiro**, só para gestão, com filtro de mês. Mostra as 6 etapas do cano, da campanha ao resultado. Em cada etapa aparecem a taxa de passagem e as **goteiras**, isto é, quanto se perdeu, em número e em R$ estimado. No topo fica um quadro "**Onde agir primeiro**" com as 3 maiores perdas em R$, cada uma com um link para a tela que resolve.

A v1 usa **só dados que já existem**. O que ainda não medimos aparece como um cartão cinza "ainda não medido", e não com zero. Esses cartões mostram ao dono onde está o ponto cego e já servem de vitrine para as próximas entregas.

## Etapas na v1

| # | Etapa | Números (fonte) | Goteira em R$ |
|---|---|---|---|
| 1 | Marketing | Leads por origem (`acquisition`), investimento lançado (`CampaignSpend`), custo por lead | — (sem impressões nem CTR: cartão "ainda não medido") |
| 2 | Atendimento | Conversas → atendidas → com desfecho → agendaram (`computeFunnel`, já existe) | (perdidos + sem desfecho) × ticket médio |
| 3 | Agenda e recepção | Agendados → confirmados → presentes; faltas e cancelamentos (status da agenda local + ponte) | faltas × ticket médio |
| 4 | Consultório | Consultas × retornos × exames (`classifyAppointmentKind`) | Cartão "ainda não medido": falta registrar indicação → realização |
| 5 | Financeiro | Faturado (ponte) → nota emitida → entrou no banco (`cruzarMes`, já existe) | faturado − recebido. Glosa: "ainda não medido" |
| 6 | Resultado | Receita, custos, despesas e resultado do mês (DRE) | — (só aparece se a clínica usa o Financeiro) |

## Regras de negócio

- **É uma fotografia do mês, não uma coorte.** As conversas do mês não são os mesmos pacientes das consultas do mês. A tela diz isso numa linha, para ninguém ler como se fosse o caminho de cada paciente.
- **Todo valor em R$ estimado traz o selo "estimativa"** e a conta à vista, por exemplo "12 faltas × R$ 250", como já fazemos no Relatório. Sem ticket médio cadastrado, a goteira mostra só a contagem e o aviso para cadastrar o ticket.
- **"Onde agir primeiro"** ordena só as goteiras que têm R$. Cada uma leva para a tela da ação:
  - Atendimento → Chat / Esperando
  - Faltas → Agenda / Automações
  - Faturado não recebido → Financeiro › Contas em aberto

## Casos de borda

- **Clínica sem ponte, ou ponte fora do ar:** as etapas 3 e 5 mostram o aviso `BridgeProblem`, e o resto da tela carrega normalmente. Cada etapa falha sozinha.
- **Clínica sem Financeiro:** a etapa 6 some e a 5 mostra só o faturado.
- **Divisão por zero** (sem conversas, sem agendamentos): mostra "—", nunca `NaN` nem 0%.
- **Valores:** contas em centavos, arredondamento só na hora de exibir.
- **Isolamento:** `clinicId` sempre vem da sessão, e a aba só abre para gestão (`managerOnly` no servidor, não só no menu).

## Arquivos

- `src/lib/money-funnel.ts` + `.test.ts`: função pura `buildMoneyFunnel(inputs)` → etapas, goteiras e top 3. Reaproveita `computeFunnel` e `cruzarMes`.
- `src/actions/money-funnel.ts`: busca as fontes em paralelo (`Promise.allSettled`) e checa gestão.
- `src/components/clinic/bi/money-funnel-tab.tsx`: a tela (o cano em etapas e o quadro do topo).
- `src/components/clinic/bi/report-tabs.tsx`: nova aba.
- `src/app/(clinic)/clinic/relatorio/page.tsx`: rota `?aba=dinheiro`.

## Fatias

1. **Cálculo puro com TDD:** `buildMoneyFunnel` com os casos de borda acima.
2. **Etapas 2 e 3 na tela:** dados mais sólidos, já dá para ver na demo.
3. **Etapas 1, 5 e 6 + "Onde agir primeiro"** e os cartões "ainda não medido".
4. **Revisão:** `/ponytail-review`, checagem de gestão e de isolamento, conferência na clínica demo.

## Fora desta entrega (viram itens próprios)

- Impressões, cliques e CTR (APIs do Google e Meta Ads)
- Indicação → realização (etapa 4)
- Glosa e atraso de recebimento por convênio
