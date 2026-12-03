# BI financeiro didático (para o dono, não para o contador)

Princípio: **uma pergunta por tela, resposta na primeira linha, número grande, explicação em uma frase sem jargão.** O gráfico confirma o texto; nunca o substitui.

Gráficos: SVG/divs com Tailwind, como `metas-dre.tsx` e `occupancy-tab.tsx`. Sem lib nova. Acessível: cada gráfico tem o mesmo dado em texto/tabela (leitor de tela) e não depende só de cor (verde/vermelho + sinal + rótulo).

## 1. DRE em cascata (waterfall)

Dados prontos: `leituraGerencial(secoes)` em `src/lib/fin/dre-leituras.ts` devolve `Degrau[] {rotulo, centavos, subtotal, pctBp}`:
Receita → (−) variáveis → **Margem de contribuição** → (−) fixos → **Resultado operacional** → (±) financeiro → (−) IR/CSLL → **Resultado líquido**.

Desenho: cada degrau é uma barra que começa onde o anterior terminou; subtotais encostam no zero. Escala única = maior valor absoluto acumulado. Texto ao lado de cada barra: valor + "% da receita".

Frase-resumo (gerar por regra, sem IA): "De cada R$ 100 que entraram, R$ X foram para custos variáveis, R$ Y para despesas fixas e sobraram R$ Z." Já existe o parecer em `parecer.ts` — estender lá.

Tradução de termos na tela:
| Contábil | Na tela |
|---|---|
| Receita bruta | Quanto você vendeu |
| Deduções | Impostos e descontos sobre as vendas |
| Custos diretos / CMV / CSV | O que cada venda consome (material, comissão, taxa de cartão) |
| Margem de contribuição | O que sobra de cada venda para pagar as contas fixas |
| Despesas operacionais | Contas fixas do mês |
| Resultado financeiro | Juros, tarifas e rendimentos |

## 2. Termômetro do ponto de equilíbrio

Dados: `pontoEquilibrio(secoes)` em `src/lib/fin/metas.ts` (fixos ÷ índice de margem de contribuição) + receita do mês até hoje.

Desenho: barra vertical/horizontal de 0 até ~130% do equilíbrio; marca no equilíbrio; preenchimento = receita até hoje; projeção do mês tracejada só a partir do **dia 7** (`DIA_MIN_PROJECAO` — antes disso a projeção é ruído).

Frases:
- abaixo: "Faltam R$ X em vendas para pagar todas as contas do mês (≈ N atendimentos/vendas de ticket médio R$ T)."
- acima: "Contas do mês pagas desde o dia D. Daqui para frente, R$ Y de cada R$ 100 vendidos é lucro." (Y = índice de MC)
- **Margem de segurança** = (receita − equilíbrio) ÷ receita.

## 3. Fluxo de caixa projetado — 30 dias

Fonte: saldo de hoje dos bancos (saldo inicial + Σ `FinMovimento`) + itens em aberto por vencimento (`OpenItem` em `open-items.ts`: ERP pela ponte e títulos do Conecta APROVADO/AGENDADO) + recorrências (`recorrencia.ts`). Já existe a versão semanal de 13 semanas (`weeklyProjection` em `cashflow.ts`); a de 30 dias é a mesma regra **por dia** — reaproveitar, não reescrever.

**Data esperada ≠ vencimento.** Para cada pagador (cliente, convênio, adquirente) calcular o **atraso médio real** dos últimos 6–12 recebimentos e o desvio; o recebível entra na projeção em `vencimento + atraso médio`. Com menos de 3 recebimentos: usar a média geral e faixa padrão de ±30%. Com histórico: faixa = desvio ÷ atraso médio, **limitada a ±50%** — acima disso avisar "poucos dados" em vez de desenhar faixa. Mostrar a projeção como linha central + faixa baixa/alta; o alerta usa a **faixa baixa**.

Desenho: linha do saldo dia a dia; faixa de saldo mínimo (`FinEntidade.saldoMinimoCentavos`); dia em que cruza o mínimo destacado.

**Riscos com nome** (no máximo 5, do maior valor para o menor), uma linha cada:
- atraso: "O convênio X paga em média 18 dias depois do vencimento; os R$ 8.400 de DD/MM devem cair só em DD/MM."
- aperto: "A folha (R$ 22.000) sai em DD/MM; no cenário baixo o caixa da véspera é R$ 19.200 — faltam R$ 2.800."
- dados finos: "Só 2 recebimentos do cliente Y no histórico — faixa padrão ±30%."
- fonte: "Sem extrato conectado depois de DD/MM — saldo de hoje é estimado."

Frases:
- "Nos próximos 30 dias entram R$ A e saem R$ B. O dia mais apertado é DD/MM, com R$ C."
- se cruza o mínimo: "Em DD/MM o caixa fica abaixo de R$ M. Opções: antecipar R$ X de cartão, adiar a conta Y (vence DD/MM), cobrar Z em atraso."
- Separar **certo** (título com vencimento) de **estimado** (média de variáveis) na legenda.

## 4. Consultas (Prisma, sempre filtradas por entidade)

```ts
// Saldo de hoje por conta (bancos; exclui cartão e "Banco a identificar")
prisma.finMovimento.groupBy({ by: ["contaBancariaId"], where: { entidadeId, dataCaixa: { lte: hoje } }, _sum: { valorCentavos: true } })

// DRE do mês por competência: usar getOwnerDre / buildDre (src/actions/fin-dre.ts, src/lib/fin/dre.ts) — não reagregar à mão

// A receber / a pagar em aberto (Conecta): etapas que já estão no resultado e não foram pagas
prisma.finTitulo.groupBy({ by: ["natureza"], where: { entidadeId, etapa: { in: ["APROVADO", "AGENDADO"] } }, _sum: { valorCentavos: true } })
```

SQL cru só quando o Prisma não expressa (ex.: `generate_series` para preencher os 30 dias, `INSERT … ON CONFLICT`). Sempre parametrizado (`prisma.$queryRaw` com template), nunca concatenado.

## 5. Checklist de uma tela de BI

- Primeira linha responde a pergunta, com número e período.
- Fonte do número visível ("pela DRE de nov/26", "saldo no Conecta em DD/MM").
- Estado vazio útil ("Sem receita lançada em dezembro ainda").
- Previsto/estimado visualmente diferente de realizado.
- "Ocultar valores" (borrar) respeitado — já existe no layout.
- Celular: o texto vem antes do gráfico.
