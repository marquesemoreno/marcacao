# Fatia 4 do Financeiro — primeiros relatórios (plano curto)

Itens 36, 41 e 39 da matriz de `docs/levantamento-referencias-financeiro.md` §5. Só usam dado
que o Conecta já tem; nenhuma ponte nova, nenhuma migration.

## O que já existe e é reaproveitado

- **DRE › Comparar meses** (`src/lib/fin/dre-compare.ts`, `getOwnerDreComparison`): meses
  seguidos lado a lado, % da receita e variação do último contra o anterior. Uma chamada à
  ponte por mês.
- **Escada do caixa** (`escada-caixa.ts`) — o item 34 da matriz já está coberto.
- **Envelhecimento** (`aging.ts`) e **Convênios** (`convenios.ts`, prazo lote → pagamento).

## 4a — DRE contra o mesmo mês do ano anterior

- No seletor de Comparar, nova opção **"Mesmo mês do ano anterior"**: duas colunas
  (mês de 2025 × mês de 2026) e a variação, reusando `compareDre` com a lista `[mês−12, mês]`.
  Duas chamadas à ponte, não 13.
- Regra: ano anterior sem receita nem despesa = "sem dado no ano anterior" (não 0%).
- **Fora:** média dos 12 meses (12 chamadas à ponte; o "Comparar 12 meses" já dá a visão).

## 4b — Curva ABC das despesas

- Nova seção em Relatórios › DRE (ou aba própria): despesas do período **por conta do plano**
  (ponte + Conecta, as mesmas linhas da DRE), da maior para a menor, com % e % acumulado.
- Classes: **A** até 80% acumulado, **B** até 95%, **C** o resto. Período: mês, trimestre ou
  12 meses (uma chamada à ponte cobrindo o intervalo, não uma por mês).
- Por **fornecedor** só nas contas lançadas no Conecta (a ponte manda total por conta, sem
  fornecedor): segunda tabela "Fornecedores (só o lançado no Conecta)", com o aviso dito assim.
- Regra pura com TDD: empate, conta negativa (estorno) fora, total zero = sem dado.

## 4c — Prazo médio real

- **Pagamento** (contas a pagar do Conecta, pagas no período): dias da emissão ao pagamento e
  dias de atraso sobre o vencimento, médios **ponderados pelo valor**, geral e por fornecedor.
- **Recebimento**: contas a receber do Conecta (mesma conta) + **convênios** pela ponte
  (fechamento do lote → recebimento, que `convenios.ts` já tem). Particular fica de fora: o
  sistema da clínica não manda data de recebimento — vai para "ainda não medido".
- Mostra também o ciclo: prazo médio de recebimento − de pagamento (quanto a clínica financia).
- Regra pura com TDD: baixa parcial conta pelo valor baixado; estorno fora; menos de 3 contas
  no período = "poucos dados" em vez de média.

## Ordem e entrega

Uma sub-fatia por commit, cada uma com TDD + ponytail, tsc, testes e conferência na demo
(gestão e painel do BPO). Ajuda "Como funciona" atualizada em `ajuda.ts` em cada uma.
Ordem: 4a → 4b → 4c.

## Perguntas antes de começar

1. A Curva ABC fica dentro de **DRE** (como mais um modo, ao lado de Comparar) ou numa aba
   própria **"Gastos"** em Relatórios? Recomendo dentro de DRE, para não crescer o menu.
2. Prazo médio: OK deixar particular como "ainda não medido"?

Depois destes três: meta por conta (37), caixa dia a dia (35), indicadores (38), relatório ao
consultor (42) e precificação (43) — cada um com seu plano curto.

## Entregue (10/12)

- ✅ **4a** `64129c0` — DRE › Comparar › "Mesmo mês do ano anterior". Conferida na demo.
- ✅ **4b** `33ef457` — DRE › Curva ABC (conta do plano + fornecedor do Conecta). Conferida na demo.
- ✅ **4c** `bbb5435` + `4bb026c` (tabela) — Fluxo de caixa › Prazo médio real (90 dias), ciclo. Conferida na demo.
- Decisões: Curva ABC dentro de DRE; particular fica "ainda não medido" no prazo médio.
- Painel do BPO usa os mesmos componentes; não conferido com login de escritório.
