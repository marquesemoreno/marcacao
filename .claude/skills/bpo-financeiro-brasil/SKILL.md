---
name: bpo-financeiro-brasil
description: Guia para construir e mexer no módulo financeiro/BPO do Conecta para qualquer empresa brasileira (saúde, serviços, comércio, consultorias, PMEs) — competência × caixa, operação de BPO multi-empresa (caixa de entrada, aprovação, conciliação OFX/Open Finance), motor de precificação (serviço, produto, pacote; Simples, Presumido, IBS/CBS), emissão e conferência fiscal (NFS-e, NF-e/NFC-e, carnê-leão/Receita Saúde) e BI didático para o dono (DRE em cascata, ponto de equilíbrio, caixa de 30 dias). Use ao criar ou alterar qualquer coisa em src/lib/fin, src/actions/fin-*, /clinic/financeiro, /bpo ou prisma Fin*.
---

# BPO Financeiro Brasil

Regras do domínio + como elas já estão no código. Leia antes de escrever; o módulo já tem quase tudo, e o trabalho costuma ser **ligar peças existentes**, não criar novas.

Junto com `/ponytail`: menor mudança completa, reaproveitar `src/lib/fin/*`, `shortcut:` quando aceitar um limite.

## 0. Stack real (não a que o pedido supõe)

| Pedido costuma dizer | O projeto usa |
|---|---|
| Express + EJS | Next.js 15 App Router; regra em `src/lib/fin/*.ts` (pura, testada) → `src/actions/fin-*.ts` ("use server") → `src/components/clinic/bi/*.tsx` |
| SQL à mão | Prisma 5 + Postgres/Supabase; DDL em `prisma/migrations/<ts>_<nome>/migration.sql` |
| `tenant_id` | `FinEntidade` (empresa) dentro de `FinEscritorio` (o BPO). Acesso: `resolveFinEntidade(entidadeId?, permissão)` em `lib/fin/fin-access.ts` |
| Apache ECharts | **Nenhuma lib de gráfico instalada.** Gráficos são SVG/divs com Tailwind (`metas-dre.tsx`, `occupancy-tab.tsx`, `billing-tab.tsx`). Só adicionar lib se um gráfico real não couber nisso — e perguntar antes |

Detalhes do módulo: `docs/PLANO_MODULO_FINANCEIRO.md` (plano aprovado) e `docs/analise-plataforma-consultor-ia.md`.

## 1. Invariantes (nunca quebrar)

- **Dinheiro em centavos inteiros**: `number` na lógica, `BigInt` no banco. Percentual em **pontos-base** (1% = 100). Helpers: `lib/fin/money.ts` (`toCentavos`, `formatBRL`, `splitInstallments`), `lib/fin/rateio.ts` (`dividir` sem perder centavo).
- **Competência ≠ caixa.** DRE lê `FinTitulo.dataCompetencia`; caixa/DFC lê `FinMovimento.dataCaixa`. Nunca somar os dois no mesmo número. Ver §2.
- **Fonte da verdade única por entidade** (`fonteLancamentos`: ERP da empresa *ou* Conecta). Mesma conta nos dois = contada duas vezes.
- **Mês fechado não se reescreve**: correção entra no mês aberto (`period-lock.ts`). Estorno, nunca delete de movimento.
- **Conciliação sem "ajuste"**: diferença não explicada = 0 ou a tarefa fica vermelha.
- **IA só sugere** (classificação, leitura de boleto): passa por `src/lib/ai-gateway.ts` (trava no CI); confiança baixa → fila de revisão humana.
- **Segredo/PII**: CPF de PF cifrado (`token-crypto`); nada de dado pessoal em URL ou log.

## 2. Competência × caixa — casos que sempre aparecem

| Fato | Competência (DRE) | Caixa (banco) |
|---|---|---|
| Venda/serviço à vista Pix | receita no dia do fato gerador | entra no mesmo dia (chave E2E) |
| Cartão crédito 3× | receita **bruta** na data da venda; **MDR** como custo direto na mesma competência | 3 parcelas líquidas da adquirente (D+30/60/90) |
| Antecipação de recebíveis | taxa em **resultado financeiro** (seção 5) | crédito único antecipado |
| Boleto emitido | receita na emissão/serviço | quando o banco liquida (nosso número / linha digitável) |
| Convênio / cliente com prazo | receita no atendimento; glosa/desconto como **dedução** quando conhecida | quando paga |
| Comissão / repasse a profissional | custo direto na competência da venda | quando paga ao profissional |
| Compra de bem durável | **não** é despesa: imobilizado + depreciação (`lib/fin/balanco.ts`) | sai no pagamento |
| Transferência entre contas/empresas do grupo | nem receita nem despesa | movimento nas duas pontas |
| Venda com **split payment** (IBS/CBS, previsto p/ 2º sem. 2027) | receita bruta; IBS/CBS destacado como dedução | chega **líquido** do tributo retido pelo banco/adquirente: a conciliação espera o líquido, o tributo retido vira crédito/quitação na conta-corrente fiscal |
| Retenção na fonte (IRRF, CSRF, ISS, INSS) | receita cheia; retenção como tributo antecipado | entra o líquido |

PF (carnê-leão / livro-caixa) é **regime de caixa** por lei: para entidade PF a DFC é o relatório principal.

## 3. Operação de BPO (estilo Nibo + WhatsApp)

Fluxo que já existe — estender, não refazer:
1. **Caixa de entrada** (`caixa.ts`, `caixa-ia.ts`): foto/PDF/XML de boleto, NF, comprovante → rascunho de título.
2. **Título** (`workflow.ts`: RASCUNHO → AGUARDANDO_APROVACAO → APROVADO → AGENDADO → PAGO / REJEITADO). Previsto (rascunho/aprovação/rejeitado) **fica fora da DRE**.
3. **Aprovação do dono com 1 clique**: `/clinic/financeiro/aprovar`; aviso por WhatsApp/e-mail.
4. **Conciliação** (`ofx.ts`, `conciliacao.ts`, `regras-conciliacao.ts`): passes chave forte (E2E Pix, nosso número, NSU) → valor + janela ±3 dias úteis → transposição (diferença ÷ 9, só sugestão) → agrupamento de adquirente. Sobra vai para "Banco a identificar" (`conta-espera.ts`). Cada pendência tem **um tipo**:
   - *prazo* (some sozinha em 1–5 dias úteis: Pix agendado, crédito de cartão D+1) — não lança nada;
   - *ajuste* (tarifa, juros, IOF, erro de valor/conta, duplicado) — lança a correção, nunca "diferença";
   - *investigar* (sem explicação, contestada, velha).
   Escalar por **valor** (acima da materialidade da entidade, `materialidadeCentavos`/`materialidadeBp`) e por **idade** (0–30 acompanha, 31–60 investiga, 61–90 consultor, 90+ sócio). O mesmo tipo de pendência em 3+ meses seguidos = problema de processo: virar regra de conciliação ou tarefa.
5. **Fechamento**: roteiro de tarefas (`tarefas.ts`), auditoria (`auditoria.ts`), cruzamento com o ERP (`cruzamento.ts`), DRE + parecer (`parecer.ts`). **Portão**: projeção e parecer só sobre mês com conciliação fechada; mês aberto aparece como "parcial".
6. **Cobrança** (contas a receber vencidas): pontuar o pagador pelo histórico (paga em dia / às vezes atrasa / atrasa sempre) e escolher o tom; uma mensagem por cliente juntando os títulos; **nunca cobrar quem pagou nos últimos 14 dias** sem conferir a baixa (marcar "pode já ter pago"); nada sai sem o dono ou o analista aprovar. Canal: o WhatsApp/e-mail que o Conecta já usa, respeitando consentimento.

Papéis (`fin-permissions.ts`): SOCIO fecha/reabre/configura; ANALISTA lança e concilia; CONTADOR_LEITURA só lê; GESTOR (dono) aprova pagamento e, sem escritório ou com chave liberada, cadastra o gerencial (`podeCadastrarGerencial` + `fin_travas_gestao`). **Ação que escreve confere a regra no servidor**, não só esconde o botão.

Open Finance: ver `references/integracoes.md`. Regra: todo extrato (OFX, CSV, webhook de agregador) vira a **mesma** linha de extrato com id idempotente; a conciliação não sabe de onde veio.

## 4. Multi-setor

O código nasceu em clínicas; ao generalizar:
- Segmento é **dado**, não `if`: plano de contas modelo por segmento (`chart-of-accounts.ts` tem o de saúde), centros de custo livres por entidade (`FinCentroCusto`), contrapartes com prazo próprio.
- Seções da DRE são universais: 1 Receita bruta · 2 Deduções · 3 Custos diretos (CMV/CSV, comissões, MDR) · 4 Despesas operacionais · 5 Resultado financeiro · 6 IR/CSLL.
- Vocabulário de tela vem do segmento ("paciente", "cliente", "aluno"); nunca hard-code "clínica" em `src/lib/fin`.

## 5. Onde está cada assunto

| Assunto | Ler |
|---|---|
| Tributos (Simples, Presumido com LC 224, Real, dividendos da Lei 15.270, IBS/CBS, redutores, ISS, NFS-e/NF-e, carnê-leão, Receita Saúde) | `references/regras-fiscais-tributarias.md` |
| Preço de serviço, produto e pacote; markup; ponto de equilíbrio | `references/motor-precificacao.md` |
| DRE em cascata, termômetro de equilíbrio, caixa 30 dias, texto narrativo, consultas | `references/bi-didatico-queries.md` |
| OFX, Open Finance, emissores fiscais, pontes de ERP | `references/integracoes.md` |

**Regra tributária detalhada e datada** (alíquotas, anexos, prazos, datas de leiaute): skills do OpenAccountants instaladas em `~/.claude/skills` (fora do repo — licença AGPL + licença de conteúdo própria; se faltarem, baixar de `github.com/openaccountants/openaccountants/agent-skills/<nome>`):
`br-simples-nacional` (anexos, Fator R, opção IBS/CBS fora do DAS em 2027) · `brazil-vat` (PIS/Cofins, ano-teste 2026, transição até 2033) · `brazil-einvoice` (NF-e, NFC-e, NFS-e nacional, datas dos grupos IBS/CBS) · `br-municipal-taxes` (ISS por município) · `br-income-tax` (PF, livro-caixa, carnê-leão, dividendos da Lei 15.270) · `brazil-corporate-tax` (IRPJ/CSLL, Presumido × Real, aumento da presunção da LC 224) · `brazil-payroll` (folha, encargos — base do Fator R).
Elas são **ano-calendário 2026**: conferir a data de cópia no fim de cada arquivo antes de usar um número.

## 6. Como trabalhar aqui (regras do projeto)

- **TDD**: teste em `src/lib/fin/<x>.test.ts` primeiro (vitest), regra pura sem Prisma; depois action e tela.
- **Migrations o usuário aplica** (ou pede): nunca `--shadow-database-url` contra produção. Tabela nova: `ENABLE ROW LEVEL SECURITY`; não adicionar coluna em modelo quente (Clinic, Message, Contact, Appointment) — tabela à parte.
- Tela antes da migration deve **degradar** (pegar `P2021` e mostrar aviso), não quebrar.
- Server action fora do admin **não recebe `clinicId` do navegador** (guard test); ações de admin em `src/actions/admin*.ts`.
- Sem `tsc` local (pouca RAM): `npx eslint <arquivos>` + `npx vitest run <caminhos>`; o CI roda tsc.
- Conferir na clínica demo em produção; dados de teste com prefixo `TESTE` e apagados no fim.
- Texto de tela em pt-BR simples, sem jargão contábil sem explicação (ver BI didático).

## 7. Nunca

- Inventar alíquota, vida útil, prazo de convênio ou regra de município: ler da tabela/cadastro ou perguntar.
- Dar conselho de investimento ou planejamento tributário como certeza: o sistema mostra cenário, o contador decide.
- Somar previsto (rascunho/aprovação) no realizado.
- Tapar diferença de conciliação com lançamento de ajuste.
- Adicionar dependência para o que cabe em poucas linhas (gráfico, parser, cálculo).
