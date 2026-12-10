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

---

# Fatia 4, segunda parte — 4d a 4f (plano curto, 10/12)

Itens 38, 35 e 37 da matriz. Relatório ao consultor (42) e precificação (43) ficam para um
plano próprio depois destes.

## 4d — Indicadores do mês (item 38), sem migration

- Na DRE › Um mês, uma faixa de indicadores calculados das seções que já existem
  (`dre.secoes`), cada um com o mês anterior ao lado:
  - **Lucro do dono** = resultado líquido + pró-labore (4.1.06): o que o sócio de fato tirou do
    negócio, ganhando como sócio e como "funcionário".
  - **Custo com gente** = repasse médico (3.1) + despesas com pessoal (4.1) sobre a receita.
    Em clínica é o maior custo e o mais comparável entre meses.
  - **Custo direto** = seção 3 sobre a receita (o "CMV" da clínica).
  - **Margem EBITDA** = EBITDA sobre a receita.
- Regra pura com TDD em `src/lib/fin/indicadores.ts`; receita zero = "—", nunca 0%.
- **Fora:** CMV pelos 3 métodos da planilha e prime cost de restaurante (não se aplicam);
  rentabilidade sobre patrimônio (precisa do balanço fechado, fica para depois).

## 4e — Caixa dia a dia (item 35), sem migration

- No Fluxo de caixa, tabela do mês: dia, dia da semana, entrou, saiu, saldo do dia e saldo
  acumulado — dos **movimentos bancários do Conecta** (extrato importado e baixas), a mesma
  fonte da escada do caixa. Transferência entre contas não entra.
- Embaixo, a média por dia da semana (ex.: "segunda é o dia que mais sai").
- Clínica sem extrato importado no mês = "ainda não medido" (o sistema da clínica só manda
  totais do mês, não dia a dia).

## 4f — Meta por conta (item 37), com migration

- Tabela nova `fin_metas_contas` (empresa, mês ou PADRÃO, conta do plano, valor) com
  `ENABLE ROW LEVEL SECURITY`; a migration aplicada pelo pooler de sessão, como as outras.
- Na DRE › Um mês, as contas com meta ganham "meta × realizado" e a situação que já existe
  nas metas gerais (dentro, estourou, vai estourar pelo ritmo do mês). Receita = alcançar;
  gasto = não passar.
- Cadastro no mesmo lugar das metas gerais: escolher a conta, o valor e se vale só para o mês
  ou para todo mês.
- **Fora:** meta como "% sobre o realizado" da planilha — começa em R$; se pedirem, entra depois.

## Ordem e perguntas

Ordem: 4d → 4e → 4f (as duas primeiras sem migration). Uma sub-fatia por commit, TDD +
ponytail, conferida na demo.

1. Caixa dia a dia só com os bancos do Conecta (extrato) está bom?
2. Meta por conta só em R$ (sem "% sobre o realizado") para começar?

### Entregue (10/12) — 4d a 4f

- 4d `59a80d6`: DRE › Um mês › Indicadores do mês (lucro do dono, custo com gente, custo direto, margem EBITDA, com o mês anterior).
- 4e `9f49a1d`: Fluxo de caixa › Caixa dia a dia (bancos do Conecta, sem transferência; média por dia da semana até hoje).
- 4f `eb703b8`: Metas › Metas por conta (tabela `fin_metas_contas` com RLS, aplicada; só R$; conta soma as filhas).
- Conferidos na demo. Fica para depois: "% sobre o realizado" na meta por conta; contas de rendimento (5.5) contam como teto.
