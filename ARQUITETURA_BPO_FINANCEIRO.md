# Arquitetura — Módulo Financeiro, BPO e Precificação

**Data:** 30/11/2026 · **Complementa:** [docs/PLANO_MODULO_FINANCEIRO.md](docs/PLANO_MODULO_FINANCEIRO.md) (plano mestre aprovado em 28/11) e [docs/analise-nibo-funcionalidades.md](docs/analise-nibo-funcionalidades.md).

Este documento não substitui o plano mestre. Ele acrescenta quatro coisas que o plano não tinha:

1. o financeiro como **módulo separável**, que sirva para outras empresas além de clínicas;
2. o **motor de precificação** de consultas, procedimentos e pacotes;
3. o **fluxo operacional do BPO** (documento → aprovação → pagamento → conciliação) com estados e telas;
4. a **análise dos 10 repositórios** indicados, com filtro de licença.

---

## 0. Duas correções de premissa

| O pedido supôs | O projeto real | Consequência |
|---|---|---|
| Node.js + **Express + EJS** | **Next.js 15 (App Router) + Prisma 5 + Supabase Postgres**, Server Actions em `src/actions`, regras puras em `src/lib/**` testadas com vitest | As "telas EJS" viram **rotas do App Router**. Não há Express no Conecta (Express existe só nas pontes Firebird, em `CLIENTES/<CLINICA>/index.js`, fora do repositório). |
| Isolamento por `clinic_id` / `tenant_id` | O tenant do financeiro é a **entidade financeira** (`fin_entidades`), ligada a um escritório de BPO (`fin_escritorios`) e, opcionalmente, a uma clínica | Toda tabela financeira tem `entidade_id`. `clinic_id` aparece só em `fin_entidades` (ligação opcional). É isso que permite atender empresas que não são clínicas. |

---

## 1. O que já existe (29–30/11/2026)

| Peça | Onde | Estado |
|---|---|---|
| Tenancy: escritório, membros, entidades, acessos | `fin_escritorios`, `fin_membros`, `fin_entidades`, `fin_entidade_acessos` (migration `20261129010000`) | no ar |
| Plano de contas padrão (28 contas, 8 grupos) | `fin_plano_contas`, `src/lib/fin/chart-of-accounts.ts`, `scripts/fin-seed-plano-padrao.ts` | no ar, semeado |
| Classificação das contas do ERP no plano padrão | `fin_mapeamento_contas`, `src/lib/fin/account-mapping.ts`, `account-suggest.ts` | no ar |
| Dinheiro em centavos, saldo, estorno, transferência, mês fechado | `src/lib/fin/money.ts`, `balance.ts`, `period-lock.ts` | regras puras com testes |
| Papéis e permissões financeiras | `src/lib/fin/fin-permissions.ts`, `fin-access.ts` | no ar |
| DRE (um mês e comparativa), 13 semanas, vencidos por idade | `dre.ts`, `dre-compare.ts`, `cashflow.ts`, `aging.ts`; Relatórios › DRE e › Financeiro | no ar (fonte: ERP pela ponte) |
| Carteira do BPO com semáforo | `/bpo`, `/bpo/[entidadeId]`, `/admin/bpo`, `portfolio-health.ts` | no ar, ainda não usada logada como BPO |

Fica tudo como está. O que vem abaixo **acrescenta**.

---

## 2. Matriz comparativa das referências

### 2.1 Licenças (o filtro vem primeiro)

| Repositório | Licença real | Pode copiar código? | Uso permitido aqui |
|---|---|---|---|
| bigcapitalhq/bigcapital | **AGPL-3.0** | **Não** | Só ideias de fluxo, lidas e reescritas do zero |
| InvoiceShelf/InvoiceShelf | **AGPL-3.0** | **Não** | Só ideias |
| meteroid-oss/meteroid | **AGPL-3.0** | **Não** | Só ideias |
| PricingFrontier/haute | **AGPL-3.0** (o GitHub mostra "NOASSERTION", mas o `LICENSE` é AGPL) | **Não** | Só ideias |
| GravetoGeek/smarteconomy | **AGPL-3.0** (`LICENSE.md`; GitHub mostra "NOASSERTION") | **Não** | Pouco útil (finanças pessoais) |
| GZimbra/PriceOps | **Sem licença** = todos os direitos reservados | **Não** | Só as fórmulas, que são conhecimento público de livro-texto |
| r69shabh/pricing-calculator | **Sem licença** | **Não** | Só a ideia de tipos de preço |
| ribato22/BillKu | MIT | Sim, mantendo o aviso de copyright | Preferimos escrever o nosso; o projeto tem 8 estrelas e é jovem |
| ilab4/gestao-financeira | MIT | Sim, com aviso | Vocabulário brasileiro; o código não serve (Laravel 7, `double` para dinheiro, uma empresa só) |
| junioweb/precificacao | BSD-3-Clause | Sim, com aviso | Só a fórmula; o repositório está parado desde 2017 |

**Por que AGPL é um bloqueio:** o Conecta é SaaS. Código AGPL dentro dele obrigaria a abrir o código-fonte do Conecta para todos os usuários. Ideias, fluxos e fórmulas não são protegidos por direito autoral; o texto do código e o desenho exato do schema são. Regra deste documento: **nenhuma linha copiada de repositório AGPL ou sem licença**. Tudo aqui foi escrito do zero, nos padrões do Conecta (`fin_*`, centavos `bigint`, pontos-base, RLS).

O Nibo é proprietário: entra só como **referência de fluxo e de experiência de uso**. Não reproduzimos telas, textos nem marca.

### 2.2 O que aproveitar de cada um

| Fonte | Ideia que vale | Como entra no Conecta | O que não seguir |
|---|---|---|---|
| **Bigcapital** | *Bank rules*: condição sobre valor, descrição e favorecido (E/OU), aplicada à linha do extrato para sugerir categoria. *Matching* entre linha do extrato e lançamento. *Transactions locking*: trava por data, com desbloqueio parcial e motivo. | `fin_regras_conciliacao` (§4.6), passes de conciliação (plano §4.4), `fin_bloqueios_periodo` com liberação temporária auditada (§4.8) | Contabilidade de partidas dobradas completa: o BPO é gerencial e a contabilidade fiscal fica com o contador (plano §4.1) |
| **InvoiceShelf** | Orçamento que vira fatura; fatura recorrente; portal onde o cliente vê e paga | Orçamento de procedimento → título a receber (o Conecta já tem fila de orçamentos, `3f5e21c`); `fin_recorrencias` | Modelo de impostos por item no estilo europeu |
| **Meteroid** | Tipos de cobrança (fixa, por uso, por vaga, avulsa, recorrente extra) e **versões de plano** (rascunho → publicado, com vigência) | Tabela de preços versionada (§5.6); cobrança da própria Sinergia aos clientes (mensalidade fixa + extras por volume de documentos) | Motor de cobrança por eventos de uso em tempo real: exagero para clínica |
| **Haute** | **Rastro de cálculo**: cada preço diz como foi calculado. **Liberação com trava**: mudança de tabela validada e com análise de impacto antes de valer | `trace` em todo resultado do motor (§5.4); simulação de impacto sobre o volume dos últimos 90 dias antes de publicar a tabela (§5.6) | Modelos estatísticos e de *machine learning* de seguro |
| **BillKu** | Dinheiro em `BigInt` + percentuais em pontos-base (igual ao nosso); regra de numeração de documentos com reinício por período; lembretes agendados por WhatsApp; link de pagamento com retorno por webhook; *legal hold* (dado sob guarda legal não é apagado) | Confirma o padrão que já usamos; `fin_numeracao` para recibos; régua de cobrança (plano, fase BPO); guarda legal de 5 anos dos documentos fiscais junto da exclusão LGPD | Ponto de venda, folha de pagamento e estoque: fora do escopo |
| **ilab4/gestao-financeira** | Separa **programação** (o que vai acontecer) de **lançamento** (o que aconteceu); forma de pagamento e tipo de documento como cadastros | Confirma `fin_parcelas` (programado) × `fin_movimentos` (realizado) | `double(10,2)` para dinheiro; *soft delete* em lançamento (nós estornamos) |
| **PriceOps** | Preço pelo divisor `custo ÷ (1 − impostos − comissão − margem)`; preço mínimo de lucro zero; desconto máximo antes do prejuízo | §5.3 (fórmulas reescritas) | Telas de cenários financeiros que não se aplicam |
| **precificacao (BSD)** | `P = C(1+M)/(1−E)`, margem sobre o custo | Oferecemos as duas formas: margem sobre o preço (padrão) e *markup* sobre o custo. A fórmula da margem no `swagger.yaml` deles está errada (`M = P(1−E)−C`, falta dividir por `C`) | — |
| **pricing-calculator** | Tipos de componente: fixo, por faixa, por quantidade, por recurso; rascunho × publicado | Itens do pacote (§5.5) | O repositório inclui `venv` e banco SQLite no git |
| **Nibo** (referência de uso) | Multiempresa com painel por cliente; caixa de entrada de documentos (app, e-mail, foto); aprovação de pagamento pelo cliente; conciliação que sugere o lançamento da linha do extrato; portal e app do cliente com a marca do escritório; tarefas recorrentes da equipe | §3 inteiro; carteira `/bpo` (feita); portal do gestor (§3.4) | DRE e indicadores de clínica, que o Nibo não tem: são diferencial nosso (análise do Nibo, §3) |

**Telas do Nibo vistas e exportação lida em 01/12/2026 (§2.3 e §2.4).**

### 2.3 O Nibo por dentro e a planilha Smart Finanças (01/12/2026)

Duas fontes vistas por dentro, só lendo, sem alterar nada:
- **o Nibo**, numa conta real de cliente (comércio, não saúde);
- **a planilha "Smart Finanças" V22.3**, de outro consultor: arquivo `.xlsm` com 56 abas, lido sem rodar macros.

Nomes, valores e documentos dos clientes ficaram de fora desta análise.

**O que o Nibo faz, tela por tela**

| Tela | Como funciona | O que muda no nosso plano |
|---|---|---|
| Menu | Início, Caixa de entrada, Gestão de caixa (Resumo, Contas & Extratos, Fluxo de caixa), Contatos (clientes, fornecedores, funcionários, sócios), Recebimentos, Pagamentos, Relatórios, Configurações, Fechamento de mês, Arquivo permanente | Mesmo agrupamento no `/bpo/[ent]`; "sócios" e "funcionários" viram tipos de contraparte |
| Resumo | Duas colunas, a receber e a pagar, cada uma com as abas "próximos", "em aberto" e "vencido" e a lista por data | O nosso Financeiro já mostra isso com a idade do atraso; falta a lista "próximos" |
| Caixa de entrada | Pastas "Manual" e "Notas fiscais"; abas Pendentes e Histórico (finalizado ou excluído, por período). **Neste cliente estava vazia**: o escritório lança tudo na mão | Confirma o B3 como diferencial. O Nibo tem a caixa, mas o escritório não usa porque dá trabalho; a nossa precisa nascer do WhatsApp do cliente |
| Contas & Extratos | Lista de contas com saldo (inclui "Caixinha" em dinheiro), gráfico do saldo no mês e o extrato (data, nome, descrição, referência, identificador, entrada, saída, saldo). Ações: conciliar extrato, novo pagamento ou recebimento, transferência e **"Bloquear saldo"** | "Bloquear saldo" é o nosso bloqueio de período (§4.8), feito por conta. Adotar: travar por conta e data |
| Conciliação | Modos "Manual" e "Em lote"; filtros por período, descrição, valor mínimo e máximo, e tipo; o extrato entra por **arquivo importado** | Igual ao B4. O modo em lote confirma a fila com seleção de várias linhas |
| Regras de conciliação | Separadas por recebimento, pagamento e transferência. **SE** CNPJ/CPF da contraparte, descrição ou valor (operador e valor; várias condições) e a conta; **ENTÃO** preenche contato, categoria etc. | É exatamente `fin_regras_conciliacao` (§6). Acrescentar o tipo (recebimento, pagamento ou transferência) e o CNPJ/CPF da contraparte como campo de condição |
| Pagar | Lista de títulos com o valor em aberto e **valor e data do pagamento editáveis na própria linha**; marca várias linhas, escolhe a conta, vê o total e clica em Pagar. Há também "Importar lançamentos" e "Pagamento não agendado" | Baixa em lote na linha (B4). **Não existe etapa de aprovação do cliente**: o operador paga direto. A nossa alçada (§4.3) é diferencial, não cópia |
| Categorias | Três níveis: grupo fixo do sistema (Receitas operacionais, Custos operacionais, deduções…), subgrupo e categoria; alguns itens travados (impostos retidos); arrastar para reordenar; **"Criar com IA"**; exportar | O nosso plano padrão já é assim. Atenção: o cliente usou a **forma de pagamento** (cartão, Pix, dinheiro) como categoria de receita, e por isso a DRE não mostra de onde vem a receita. O nosso modelo separa natureza (categoria) de meio (forma de pagamento) |
| Fechamento de mês | Por mês, uma pasta com os arquivos do mês (extratos OFX, PDFs de relatório) e o botão "Fechar mês" | B6: o fechamento guarda as provas do mês (extratos e relatório gerado) junto com o travamento |
| Relatórios | Painel de acompanhamento (operacional, investimento, financiamento), análise vertical e horizontal, envelhecimento de contas a receber e a pagar, listas de contas | A nossa DRE comparativa já cobre a análise horizontal; falta o fluxo de caixa por atividade |
| Usuários | Nome, e-mail e marca "admin". Não há perfis por função | Os nossos papéis (§3.4) vão além |

**O que a planilha do consultor faz**

| Aba(s) | Como funciona | O que aproveitar (ideia, não fórmula) |
|---|---|---|
| Plano Contas | Grupo, subgrupo e conta com código numérico por faixas (100–199 para entradas à vista etc.); colunas **palavras-chave** e **lançamento obrigatório?** | Palavras-chave por conta viram sugestão de classificação (já temos `account-suggest.ts`; passa a ser configurável por entidade). **Lançamento obrigatório** vira alerta: "o aluguel deste mês ainda não foi lançado" |
| Obrigatório - Caixa e Competência | Matriz conta × mês marcando o que é obrigatório e quantos lançamentos houve | Novo alerta na carteira (`portfolio-health.ts`): conta obrigatória sem lançamento no mês fica amarela |
| CARB e CAPG | Contas a receber e a pagar: conta, descrição, data da venda ou compra, cliente ou fornecedor, parcela, valor, centro, vencimento, **tipo de documento** (boleto, cheque, duplicata, cartão, nota, débito automático, depósito, transferência), data e valor do pagamento, **desconto concedido ou recebido**, saldo devedor | Desconto na baixa e baixa parcial já estão previstos (`fin_parcelas`). Acrescentar `tipo_documento` |
| Rateios | Uma conta dividida em até 10 grupos por percentual | Igual a `fin_titulo_rateios`; acrescentar **rateio padrão por conta**, que aplica os percentuais sozinho |
| Cad_Faturamento, Cad_CMV, Cadastro_Competencia | Faturamento e CMV informados à mão por mês e centro; percentuais de competência por conta | A DRE por competência passa a aceitar **lançamentos manuais de competência** quando o ERP não traz o dado (caso da Santa Clara desde set/26) |
| DRE 22 x 21 | DRE mês a mês com **% sobre a receita e variação (Δ%) contra o mesmo mês do ano anterior** | A nossa DRE comparativa compara meses seguidos; falta "mesmo mês do ano anterior" |
| Sintético e Analítico | Resultado de caixa: entradas (à vista, a prazo, antecipações, não operacionais, empréstimos) e saídas (variáveis, fixas, não operacionais, investimentos, amortização, aplicações, distribuição de lucros) | É o fluxo de caixa gerencial, com os mesmos grupos do painel do Nibo. Vira o relatório "Resultado de caixa" |
| Controles (painel) | Faturamento, gasto variável (R$ e %), gasto fixo (R$ e %), margem de contribuição, lucro, lucratividade e lucratividade acumulada | Cartões de indicadores no topo da DRE; a margem de contribuição alimenta o ponto de equilíbrio da precificação |
| Saldos-Conferência | Por banco e por dia: saldo da planilha × saldo real × diferença; **taxa do cheque especial ao mês** | Prova diária de saldo (já prevista no B4) e **custo do cheque especial** quando o saldo projetado fica negativo (no "pior momento" do Financeiro) |
| RCA Diário | Por dia: vendas à vista e a prazo, entradas, pagamentos, saldo do dia, a receber e a pagar | Visão diária do caixa em `/bpo/[ent]` |
| Cad_Metas e Rel_Metas | Meta global (faturamento, CMV) e metas por conta de saída; relatório meta × realizado | Nova entrega: **metas por conta** e DRE com coluna "meta" |
| Relatório para Consultor | Quantidade de lançamentos, contas atrasadas (quantidade e total), a receber e recebido, a pagar e pago, caixa por mês, análise dos lançamentos do mês | É a nossa carteira `/bpo`; acrescentar a **quantidade de lançamentos no mês**, que mostra quando o cliente parou de mandar documentos |
| Configuração e Controles | Perfis (Acesso total, Estratégico, Tático…) com LIBERADO ou BLOQUEADO por função; mês fechado bloqueia lançamento; exportação por e-mail ao consultor | Confirma os papéis e o fechamento. **Não copiar:** usuários e senhas ficam em células da própria planilha, legíveis por qualquer pessoa que abra o arquivo. Esse é um dos argumentos para levar o cliente ao sistema |

**Licença.** A planilha é material comercial do consultor que a criou. Aproveitamos ideias de processo e de relatório; fórmulas, textos e layout não são copiados.

**Conclusão.** O Nibo é forte na operação: baixa em lote, regras, extrato e arquivos do fechamento. A planilha é forte na gestão: metas, lançamento obrigatório, DRE contra o ano anterior, margem de contribuição e custo do cheque especial. Nenhum dos dois tem aprovação do cliente nem indicadores de clínica. O módulo do Conecta junta os dois e acrescenta os indicadores de saúde.

### 2.4 Exportação do Nibo: o formato que o importador lê (B7)

Exportado em 01/12/2026 da conta de um cliente real. Foram usados três arquivos, e abaixo só o **formato** deles; nomes e valores ficaram de fora:
- categorias;
- contas pagas de out/2026;
- contas recebidas de out/2026.

**Como exportar.** No Nibo, os relatórios Contas pagas e Contas recebidas têm o ícone de nuvem → "Baixar em XLS". As categorias ficam em Configurações › Categorias, no ícone de nuvem. O Nibo gera o arquivo e avisa no sino.

**Categorias** (`Grupo | Subgrupo | Categoria | Tipo`):
- **Grupo** são 5 fixos do Nibo:
  - Receitas operacionais;
  - Custos operacionais;
  - Despesas operacionais e outras receitas;
  - Atividades de investimento;
  - Atividades de financiamento.
- **Subgrupo** é do escritório e pode vir vazio.
- **Tipo** é Entrada ou Saída.

O importador cria a árvore no plano da entidade e propõe o `grupo_dre` de cada categoria pelo nome; o analista confirma, como já acontece no mapeamento das contas do ERP. Alguns casos são automáticos:
- as categorias de imposto retido recebem o `papel_sistema` sozinhas (§4.9 b);
- "Juros Pagos" e "Descontos Concedidos" também;
- receitas por forma de pagamento (Cartão, Pix, Dinheiro…) são sinalizadas: o importador sugere juntar numa categoria de receita e mover a forma para `fin_parcelas.forma`.

**Contas pagas e Contas recebidas** (uma aba `Table1`, cabeçalho na linha 1, uma linha por **categoria × centro de custo**):

| Coluna do Nibo | Formato | Vai para |
|---|---|---|
| Id | inteiro, **repete quando o lançamento tem rateio** | agrupa as linhas num título; `origem='NIBO'`, `origem_id=Id` (reimportar não duplica) |
| Vencimento | dd/mm/aaaa | `fin_parcelas.vencimento` |
| Competência | dd/mm/aaaa | `fin_titulos.data_competencia` (difere da data de pagamento em 4% das contas pagas e 26% das recebidas) |
| Previsto para | dd/mm/aaaa | data prevista no fluxo de caixa |
| Data de pagamento | dd/mm/aaaa | `fin_movimentos.data_caixa` (baixa) |
| CPF/CNPJ | quase sempre vazio | `fin_contrapartes.documento` quando houver; senão a contraparte é casada pelo nome |
| Nome | texto ("FORNECEDOR AVULSO" e "CLIENTE AVULSO" são genéricos) | `fin_contrapartes` |
| Descrição, Referência, Detalhamento | texto | `descricao`, `documento_numero` |
| Categoria | nome, igual ao arquivo de categorias | `fin_titulo_rateios.conta_id` |
| Centro de Custo | nome ou vazio | `centro_custo_id` (cria se não existir) |
| Valor categoria/centro de custo | número; **negativo em contas pagas**, positivo em recebidas | valor absoluto da linha do rateio; a soma por Id é o valor do título |
| Identificador | sempre "Sem identificador" neste cliente | ignorado |
| Banco | apelido da conta ("Caixinha", banco…) | `fin_contas_bancarias` (cria pelo apelido) |
| Número NFS-e | só em recebidas | `documento_numero` do título a receber |

O que o arquivo mostrou:
- **Rateio na prática:** 3 de 164 pagamentos têm mais de uma linha, sempre folha dividida por categoria (salário + horas extras, comissão + salário). Isso confirma o rateio por categoria do §4.9 c.
- **Não vem no arquivo:** anexos (comprovantes e boletos), o status de conciliação e os títulos **em aberto**. Os títulos em aberto saem de outro relatório, Contas a pagar e Contas a receber, que tem o mesmo formato sem a data de pagamento.
- **Ordem da migração de um cliente:** categorias → contas bancárias pelo saldo do dia do corte → contas pagas e recebidas do período de histórico → títulos em aberto na data do corte. Depois, comparar o saldo de cada banco com o extrato: a diferença tem de ser zero (§7, B7).

---

## 3. O módulo separável (a sua ideia de separar o sistema por módulos)

### 3.1 Recomendação

**Sim, separar — como monólito modular, não como sistema à parte.** O financeiro fica no mesmo repositório e no mesmo deploy, mas atrás de uma fronteira que o CI vigia. Quando houver motivo concreto, ele sai para um serviço próprio sem reescrita.

| Opção | Custo hoje | Quando faz sentido |
|---|---|---|
| A. Tudo misturado (como está em `src/lib/fin`) | zero | já não serve: dificulta vender para quem não é clínica |
| **B. Módulo com fronteira no mesmo repositório (recomendado)** | 1 entrega (§7, M0) | agora |
| C. Serviço/repositório separado, banco próprio | alto: login, deploy, migrations, monitoramento em dobro | quando outra equipe cuidar dele, ou um cliente exigir banco isolado, ou o volume justificar |

Por que não separar de vez agora: a carteira do BPO já lê a ponte das clínicas, a agenda e os perfis de paciente do Conecta. Num serviço separado, cada uma dessas leituras vira uma API a manter. O ganho só aparece com escala que ainda não temos.

### 3.2 As três camadas do módulo

```
src/modules/financeiro/
├── core/            ← serve para QUALQUER empresa
│   ├── money, balance, period-lock, chart-of-accounts, dre, dre-compare,
│   ├── cashflow, aging, portfolio-health, workflow (§4), pricing (§5)
│   └── tudo puro e testado; não importa nada de clínica
├── saude/           ← pacote do segmento saúde (liga por entidade)
│   ├── repasse médico, guias TISS e glosas, Receita Saúde (PF)
│   └── pricing-saude: sala por minuto, repasse, convênio
└── conectores/      ← de onde vêm os dados
    ├── erp-bridge   (ponte Firebird: CPR1/2/3, CUSTOS — já existe)
    ├── nibo         (API, leitura e importação)
    ├── agenda       (atendimento concluído → receita)
    └── ofx, csv, planilha
```

Telas: `src/app/(financeiro)/...` com layout próprio (já é assim em `/bpo`). As abas de DRE e Financeiro do Relatório da clínica continuam usando os mesmos componentes, com o `scope` que já existe (`FinScope`).

**Regra de fronteira, vigiada no CI** (mesmo modelo da trava de RLS em `src/lib/rls-migrations.guard.test.ts`):
- `core/` só pode importar de `core/`, `@/lib/prisma`, `@/lib/session` e `@/lib/audit-server`;
- `saude/` pode importar de `core/`;
- nada fora do módulo importa de dentro dele, exceto pelo `index.ts` público.

A mudança de `src/lib/fin/*` para `src/modules/financeiro/core/*` é mecânica: os testes já existem e provam que nada quebrou.

### 3.3 O que muda para atender empresas que não são clínicas

| Ponto | Hoje | Proposta |
|---|---|---|
| Tipo da entidade | `CLINICA_PJ`, `PROFISSIONAL_PF`, `PROFISSIONAL_PJ` | + `EMPRESA_PJ`, `EMPRESA_PF` |
| Segmento | não existe | `fin_entidades.segmento`: `SAUDE`, `SERVICOS`, `COMERCIO`, `OUTRO` |
| Plano de contas modelo | um modelo, de clínica | um modelo **por segmento** (`fin_plano_contas.modelo`). O de saúde é o atual; o de serviços troca "repasse médico" por "custo de prestação" |
| Funções de saúde | sempre presentes | ligadas por entidade em `fin_entidade_modulos` (repasse, TISS, precificação de saúde) |
| Login | `UserRole.BPO` = escritório | o mesmo papel serve ao **gestor de uma empresa que não é clínica**, com acesso dado em `fin_entidade_acessos`. Sem clínica, sem chat, sem agenda |
| Marca | Conecta Saúde | o módulo pode ter marca própria. A decisão de marca com o consultor (Sinergia) ainda está aberta e precisa de acordo por escrito |

### 3.4 Quem vê o quê

| Perfil | Onde entra | O que faz |
|---|---|---|
| Sócio do escritório | `/bpo` | tudo; fecha e reabre o mês; publica a tabela de preços |
| Analista | `/bpo` | classifica documentos, lança, concilia, prepara o fechamento |
| Contador (só leitura) | `/bpo` | consulta e exporta |
| Gestor do cliente (clínica ou outra empresa) | `/financeiro` (portal, celular primeiro) | aprova pagamentos, envia documentos, vê saldo, DRE e caixa |
| Profissional (médico) | `/financeiro/repasse` | só o próprio repasse e a própria produção |
| Gestão da clínica no Conecta | Relatórios › DRE/Financeiro | o que já existe |

**Obrigatório antes de criar o primeiro login de BPO ou de gestor que aprova pagamento:** a tela de verificação em duas etapas para esses perfis. Hoje ela só existe para o admin e para a gestão da clínica.

---

## 4. Fluxo operacional do BPO

### 4.1 Contas a pagar: do documento ao extrato

```
 WhatsApp / foto no app / e-mail / upload
                 │
         ┌───────▼────────┐  leitura automática: linha digitável, XML de NFS-e,
         │   RECEBIDO     │  valor, vencimento, CNPJ do emissor (IA via ai-gateway)
         └───────┬────────┘
                 │ extraiu
         ┌───────▼────────┐  falta dado ──► PENDENTE_INFO ──(cliente responde)──┐
         │     LIDO       │  duplicado  ──► DUPLICADO (fim)                      │
         └───────┬────────┘  não é conta ─► DESCARTADO (fim)                     │
                 │ analista confirma categoria/centro  ◄────────────────────────┘
         ┌───────▼────────┐
         │  CLASSIFICADO  │──── vira título a pagar (fin_titulos, etapa abaixo)
         └────────────────┘

 Título a pagar (fin_titulos.etapa)
 RASCUNHO ─► AGUARDANDO_APROVACAO ─► APROVADO ─► AGENDADO ─► PAGO ─► CONCILIADO
     │              │    └► REJEITADO (volta ao analista com motivo)
     │              └─ abaixo da alçada: APROVADO direto (regra registrada)
     └► CANCELADO (com motivo; só sem baixa)
```

| Estado | Quem leva adiante | O que dispara |
|---|---|---|
| `RECEBIDO` | sistema | arquivo chegou; hash SHA-256 evita duplicata do mesmo arquivo |
| `LIDO` | sistema | extração concluída, com grau de confiança |
| `PENDENTE_INFO` | analista → cliente | mensagem pelo WhatsApp oficial: "Este boleto da X é de qual unidade?" |
| `CLASSIFICADO` | analista | categoria, centro de custo, vencimento e valor conferidos; cria o título |
| `AGUARDANDO_APROVACAO` | sistema | valor acima da alçada da entidade (§4.3) |
| `APROVADO` | gestor do cliente | aprovação no portal (um clique, ou em lote) |
| `AGENDADO` | analista | pagamento agendado no banco do cliente (fora do Conecta) |
| `PAGO` | analista ou importação | baixa registrada (movimento) com comprovante |
| `CONCILIADO` | analista (revisor ≠ preparador) | movimento casado com a linha do extrato OFX |

O estado financeiro (`ABERTO`, `PARCIAL`, `QUITADO`, `CANCELADO`, do plano) continua existindo. A **etapa** é a fila de trabalho; o **status** é o dinheiro. Uma regra pura decide toda mudança de etapa (§4.2), e cada mudança grava um evento (`fin_eventos`).

### 4.2 Regra de transição (JavaScript puro, testável)

```js
// src/modules/financeiro/core/workflow.ts (a escrever em TypeScript com testes)
const TRANSICOES = {
  RASCUNHO:             { enviar_aprovacao: "AGUARDANDO_APROVACAO", aprovar_por_alcada: "APROVADO", cancelar: "CANCELADO" },
  AGUARDANDO_APROVACAO: { aprovar: "APROVADO", rejeitar: "REJEITADO", cancelar: "CANCELADO" },
  REJEITADO:            { corrigir: "RASCUNHO", cancelar: "CANCELADO" },
  APROVADO:             { agendar: "AGENDADO", pagar: "PAGO", cancelar: "CANCELADO" },
  AGENDADO:             { pagar: "PAGO", desagendar: "APROVADO" },
  PAGO:                 { conciliar: "CONCILIADO", estornar_pagamento: "APROVADO" },
  CONCILIADO:           { desfazer_conciliacao: "PAGO" },
};

// Quem pode disparar cada evento (papéis de fin-permissions.ts).
const QUEM = {
  enviar_aprovacao: ["SOCIO", "ANALISTA"],
  aprovar_por_alcada: ["SISTEMA"],
  aprovar: ["GESTOR", "SOCIO"],            // SOCIO só se a entidade delegar (fin_alcadas.socio_aprova)
  rejeitar: ["GESTOR", "SOCIO"],
  corrigir: ["SOCIO", "ANALISTA"],
  agendar: ["SOCIO", "ANALISTA"],
  desagendar: ["SOCIO", "ANALISTA"],
  pagar: ["SOCIO", "ANALISTA", "SISTEMA"],  // SISTEMA = webhook do banco/PSP, no futuro
  estornar_pagamento: ["SOCIO"],
  conciliar: ["SOCIO", "ANALISTA"],
  desfazer_conciliacao: ["SOCIO"],
  cancelar: ["SOCIO", "ANALISTA"],
};

export function transicao({ etapa, evento, papel, ctx }) {
  const destino = TRANSICOES[etapa]?.[evento];
  if (!destino) return { ok: false, erro: `Não dá para "${evento}" um título em ${etapa}.` };
  if (!QUEM[evento]?.includes(papel)) return { ok: false, erro: "Seu papel não permite esta ação." };
  if (evento === "aprovar" && papel === "SOCIO" && !ctx.socioAprova) return { ok: false, erro: "Esta empresa não delegou aprovação ao escritório." };
  if (evento === "cancelar" && ctx.temBaixa) return { ok: false, erro: "Título com pagamento: estorne o pagamento antes." };
  if (evento === "conciliar" && ctx.preparadoPor === ctx.userId) return { ok: false, erro: "Quem lançou o pagamento não concilia: peça a outra pessoa." };
  if (ctx.mesFechado) return { ok: false, erro: "Mês fechado: o ajuste entra no mês aberto." };
  return { ok: true, destino };
}
```

Testes mínimos: cada transição válida; cada papel recusado; cancelar com baixa; conciliar pelo mesmo preparador; mês fechado; aprovação por alçada só vinda do sistema.

### 4.3 Alçada de aprovação

Por entidade (`fin_alcadas`):
- **até `aprova_sozinho_ate_centavos`** e com contraparte e categoria já vistas antes (aluguel, sistema, energia): aprovado pelo sistema, com o motivo gravado;
- **acima disso**: o gestor aprova no portal;
- **acima de `exige_2fa_acima_centavos`**: a aprovação pede o código da verificação em duas etapas, na hora.

**Aprovação pelo WhatsApp:** a mensagem (modelo aprovado na Meta) diz "3 pagamentos para aprovar, total R$ X" e traz um botão que **abre o portal já logado**. A aprovação acontece no portal, nunca pela resposta do botão. Motivo: um botão de mensagem não prova quem está com o celular. Aprovar respondendo "SIM" fica como decisão futura, só para valores pequenos e só do número cadastrado.

### 4.4 Contas a receber (clínica)

| Origem | Etapas |
|---|---|
| Particular (agenda ou ERP) | `PREVISTO` (agendado) → `FATURADO` (atendido) → `RECEBIDO` → `CONCILIADO` |
| Cartão | `FATURADO` → `A_LIQUIDAR` (adquirente, D+1 ou D+30, menos MDR) → `RECEBIDO` → `CONCILIADO` (1 crédito da adquirente = N vendas, passe de agrupamento) |
| Convênio | `GUIA_EMITIDA` → `LOTE_ENVIADO` → `PAGO` / `PAGO_PARCIAL` + `GLOSADO` → `EM_RECURSO` → `RECUPERADO` ou `GLOSA_ACEITA` |

Vencida sem pagamento: a régua de cobrança pelo WhatsApp oficial, que a clínica já usa, entra aqui (plano, fase BPO).

### 4.5 Telas (rotas do App Router no lugar das "views EJS")

**Operador do BPO** (desktop):

| Rota | Conteúdo | Estado |
|---|---|---|
| `/bpo` | carteira com semáforo | **feita** |
| `/bpo/hoje` | pendências do dia de todos os clientes: documentos para classificar, aprovações paradas há mais de 24 h, contas vencendo hoje e amanhã sem aprovação, linhas de extrato sem casar, tarefas do fechamento | a fazer |
| `/bpo/[ent]` | DRE e Financeiro do cliente | **feita** |
| `/bpo/[ent]/documentos` | caixa de entrada: miniatura, dados lidos, confiança, ações (classificar, pedir informação, descartar) | a fazer |
| `/bpo/[ent]/pagar` e `/receber` | listas por etapa, ação em lote | a fazer |
| `/bpo/[ent]/conciliacao` | extrato × lançamentos lado a lado, sugestões por regra, prova "diferença = 0" | a fazer |
| `/bpo/[ent]/fechamento` | checklist do mês com os três portões (plano §4.3) | a fazer |
| `/bpo/[ent]/precificacao` | calculadora, pacotes, tabela versionada (§5) | a fazer |

**Gestor do cliente e médico** (celular primeiro, PWA):

| Rota | Conteúdo |
|---|---|
| `/financeiro` | saldo das contas, a pagar nos próximos 7 dias, botão "Aprovar (3)", resultado do mês |
| `/financeiro/aprovar` | cartão por pagamento (quem, quanto, vencimento, documento), aprovar ou rejeitar, "aprovar todos" |
| `/financeiro/enviar` | foto ou arquivo do boleto ou nota, com campo opcional "do que é" |
| `/financeiro/dre` | a DRE que já existe, em versão compacta |
| `/financeiro/repasse` | o médico vê só o próprio extrato de repasse |

### 4.6 Regras de conciliação (ideia do Bigcapital, escrita do zero)

Uma regra = condições sobre a linha do extrato + ação.
- Condição: campo (`DESCRICAO`, `VALOR`, `DOCUMENTO`, `FAVORECIDO`) × operador (`CONTEM`, `IGUAL`, `MAIOR`, `MENOR`, `ENTRE`) × valor; as condições se juntam por `TODAS` ou `QUALQUER`.
- Ação: sugerir conta do plano e centro de custo, ou ignorar a linha (ex.: transferência entre contas da mesma empresa).
- A regra **sugere**; quem concilia confirma. Regras aprendidas (o analista corrigiu 3 vezes do mesmo jeito) nascem como sugestão de regra, nunca ativas.

### 4.7 Documentos: guarda e LGPD

- Arquivo no Storage privado, servido por URL assinada (como as mídias do Chat).
- Documento fiscal tem **guarda legal de 5 anos**: o pedido de exclusão do titular (LGPD) anonimiza o vínculo com o paciente, mas não apaga a nota.
- Chave Pix e documento de pessoa física ficam cifrados (`token-crypto`, como já é feito com os segredos de integração).

### 4.8 Bloqueio de período

Além do mês fechado do plano: `fin_bloqueios_periodo` trava lançamentos até uma data (ex.: "tudo até 31/10 está com o contador"). O sócio pode abrir uma **liberação temporária** de até 24 h, com motivo, e ela fica no histórico.

### 4.9 Pedidos do consultor, onde o Nibo trava (01/12/2026)

#### a) Centro de custo em árvore: empresa → filial → setor

**No Nibo:** a lista de centros de custo é plana. Não dá para pôr setores dentro de uma filial.

**No Conecta:** cada centro pode ter um centro "pai", em quantos níveis forem necessários (exemplo abaixo). O lançamento pode cair em qualquer nível. Os relatórios somam de baixo para cima: a DRE da Filial Centro já inclui os setores dela, e a da empresa inclui todas as filiais.

```
Casa Matriz (EMPRESA)
├── Filial Centro (FILIAL, CNPJ 0002)
│   ├── Produção (SETOR)
│   └── Loja (SETOR)
└── Filial Shopping (FILIAL, CNPJ 0003)
    └── Loja (SETOR)          ← o mesmo nome pode se repetir em outra filial
```

- **Proteções no banco:**
  - um centro não pode ficar dentro dele mesmo;
  - o pai tem de ser da mesma empresa;
  - o nome é único só entre os centros que têm o mesmo pai.
- **Duas formas de cadastrar filiais**, e o consultor escolhe por cliente:
  1. **Filial como centro de custo**, dentro de uma só entidade. Serve quando as contas bancárias e o caixa são os mesmos.
  2. **Filial como entidade própria**, ligada à matriz por `grupo_id`. Serve quando cada CNPJ tem banco, fechamento e acesso próprios. Neste caso, um relatório consolidado soma as entidades do grupo.

#### b) Impostos: contas editáveis, automação pelo "papel" da conta

**No Nibo:** as contas de imposto ficam travadas. Não dá para renomear, mover nem organizar, porque o lançamento de pagamento está amarrado nelas.

**No Conecta:** a amarração é pelo **papel** da conta (`papel_sistema`), não pela conta em si. O papel funciona como uma etiqueta: "esta é a conta do imposto sobre a receita", "esta é a do ISS retido".
- **O que pode:** renomear a conta, mudar de lugar, criar subcontas e reordenar. Também dá para mudar o papel de conta.
- **O que não pode:** apagar uma conta enquanto ela tem papel. Cada papel aponta para uma única conta por empresa.

Três automações usam esses papéis:

| Automação | Como funciona | O que aparece na DRE |
|---|---|---|
| **Imposto sobre a receita** (DAS do Simples, ou ISS/PIS/COFINS no Presumido) | Ao fechar a receita do mês, o sistema calcula receita bruta × alíquota efetiva. A alíquota vem da mesma tabela de regime da precificação (§5.7). Ele cria um título **a pagar em rascunho** (`origem = 'IMPOSTO'`), com vencimento no dia 20 do mês seguinte para o Simples, já na conta de papel `IMPOSTO_SOBRE_RECEITA`. O analista confere com a guia do contador: **o valor da guia prevalece** e a diferença fica registrada | O imposto aparece **no mês da receita**, mesmo antes de ser pago |
| **Retenções na nota recebida** (o cliente da clínica retém ISS, IR, PIS, COFINS, CSLL ou INSS) | O título a receber guarda o valor **bruto**. As retenções ficam em `fin_titulo_retencoes`, e a parcela a receber é o **líquido**. Com o XML da NFS-e (B3), tudo isso é preenchido sozinho | Receita bruta cheia; cada retenção na conta de dedução do seu papel |
| **Retenção em pagamento** (a empresa paga um prestador e retém IR ou INSS) | Ao pagar o líquido ao prestador, o sistema cria o título **a recolher** (DARF ou GPS) para o órgão público, com o vencimento legal | A despesa cheia com o prestador; o imposto retido fica como obrigação, não como despesa |

O Conecta **não emite guia**: quem emite é o contador. O sistema prevê, lança e confere.

#### c) Rateio por percentual **ou** por valor, na mesma tela

**No Nibo:** só dá para ratear por valor. Para dividir a energia entre produção e administrativo, o consultor cria duas categorias e faz a conta à mão.

**No Conecta:** cada linha do rateio tem categoria, centro de custo, **%** e **R$**.
- **Digitar um preenche o outro.** Ao digitar o percentual, o valor aparece; ao digitar o valor, aparece o percentual.
- **Regra:** as linhas em valor ficam fixas, e as linhas em percentual dividem **o que sobra**. Exemplos:
  - Energia de R$ 1.000,00: Produção 70% e Administrativo 30% → R$ 700,00 e R$ 300,00.
  - Conta de R$ 1.000,00: Filial Centro R$ 200,00 fixos; o resto, R$ 800,00, fica 60% Produção e 40% Loja → R$ 480,00 e R$ 320,00.
- **Os centavos fecham sempre.** A soma é exata, pelo método do maior resto. Exemplo: R$ 1.000,01 em três partes de 33,33% fica R$ 333,33 + R$ 333,34 + R$ 333,34.
- **Enquanto o rateio não fecha,** a tela mostra "faltam R$ x" ou "percentuais somam 90%", e o banco recusa salvar.
- **Rateio padrão por conta** (`fin_rateio_modelos`): a energia já vem dividida 70/30, e o analista só confirma.
- **Recomendação ao consultor:** use **uma categoria "Energia"** e divida **por centro de custo** (Produção/Administrativo), em vez de criar "Energia" e "Energia Produção". A DRE continua mostrando quanto se gasta de energia no total, e o relatório por centro mostra a divisão. As duas formas funcionam, porque cada linha tem a sua própria categoria.

#### d) Competência dividida em meses (IPTU, seguro anual, licença anual)

**No Nibo:** uma despesa anual paga uma vez cai inteira na DRE do mês em que foi lançada.

**No Conecta:** no título há a opção **"Dividir a competência por [12] meses a partir de [jan/2027]"** (de 1 a 60 meses). Atalhos prontos: IPTU, seguro e licença anual.
- **O pagamento e a DRE são independentes.** O IPTU pago em cota única sai do caixa uma vez; o IPTU pago em 10 cotas sai em 10 vezes. Nos dois casos, a DRE recebe 1/12 por mês.
- **Combina com o rateio.** Cada linha do rateio é dividida pelos meses. Exemplo: IPTU de R$ 1.200,00 dividido 50/50 entre duas filiais dá R$ 50,00 por filial por mês.
- **Lançado com atraso:** se o IPTU de jan–dez for lançado em março e janeiro e fevereiro já estiverem fechados, a parte desses dois meses entra em março, como ajuste. O mês fechado não muda.
- **Centavos exatos:** R$ 1.000,00 ÷ 12 dá meses de R$ 83,33 e R$ 83,34, com soma exata.
- Fica gravado em `fin_titulo_apropriacoes`, uma linha por rateio e por mês. **A DRE por competência lê dessa tabela.**

#### e) DRE de competência que mostra o que é devido, pago ou não

**No Nibo:** o Painel de acompanhamento ("DRE por competência") deixa de fora o que ainda não foi pago. Se um boleto da competência atrasa, ele some da DRE e o resultado do mês parece melhor do que é.

**No Conecta**, a DRE de competência lê `fin_titulo_apropriacoes` de **todo título não cancelado**, pago ou não. Competência é "a que mês pertence", não "quando saiu do caixa". O pagamento fica em `fin_movimentos` e aparece no relatório de caixa.

| Situação do título | Entra na DRE de competência? | Como aparece |
|---|---|---|
| Pago e conciliado | Sim | normal |
| Aberto, a vencer | Sim | normal |
| **Aberto e vencido** (boleto atrasado) | **Sim** | valor normal + marcador "R$ x desta linha ainda não pago (y vencidos)", que abre a lista |
| Aguardando aprovação ou rascunho | Sim, separado | linha "Previsto, ainda não aprovado", fora do total e somável com um clique |
| Cancelado | Não | — |
| **Não lançado** (o boleto nem chegou) | Não há o que somar | o alerta de **lançamento obrigatório** (B8) acusa "Energia de mar/2027 não lançada". As **recorrências** (aluguel, sistema, contador) criam o título antes do vencimento, para a DRE não ficar com buraco |

No rodapé de cada mês, a DRE mostra a **diferença entre competência e caixa**: o quanto do resultado ainda não virou dinheiro e o quanto foi pago de meses anteriores. É a conta que o consultor hoje faz à mão.

Para a Santa Clara e as clínicas com ERP, a DRE já é montada pela data de emissão dos títulos do ERP, pagos ou não (§1). Por isso ela não tem esse buraco do Nibo.

#### Código de referência (JavaScript puro, testado)

```js
const BP = 10_000;

/** Divide `total` centavos conforme `pesos`, pelo maior resto: a soma bate sempre. */
export function dividir(total, pesos) {
  const somaPesos = pesos.reduce((s, p) => s + p, 0);
  if (somaPesos <= 0) throw new Error("Pesos somam zero");
  const brutos = pesos.map((p) => (total * p) / somaPesos);
  const partes = brutos.map(Math.floor);
  let sobra = total - partes.reduce((s, v) => s + v, 0);
  const ordem = brutos.map((b, i) => [b - Math.floor(b), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; sobra > 0; k++, sobra--) partes[ordem[k % ordem.length][1]] += 1;
  return partes;
}

/** Linhas com `valor` ficam fixas; linhas com `bp` (pontos-base) dividem o resto. */
export function ratear(total, linhas) {
  if (!linhas.length) throw new Error("Rateio sem linhas");
  const fixos = linhas.reduce((s, l) => s + (l.valor ?? 0), 0);
  const pct = linhas.filter((l) => l.valor == null);
  const resto = total - fixos;
  if (resto < 0) throw new Error(`Valores fixos (${fixos}) passam do total (${total})`);
  if (!pct.length) {
    if (resto !== 0) throw new Error(`Faltam ${resto} centavos para fechar o total`);
    return linhas.map((l) => ({ ...l, valorFinal: l.valor }));
  }
  const somaBp = pct.reduce((s, l) => s + l.bp, 0);
  if (somaBp !== BP) throw new Error(`Percentuais somam ${somaBp / 100}%, precisam somar 100%`);
  const partes = dividir(resto, pct.map((l) => l.bp));
  let i = 0;
  return linhas.map((l) => ({ ...l, valorFinal: l.valor ?? partes[i++] }));
}

const mesMais = (ym, n) => {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

/** Espalha `valor` por `meses` competências; a parte de meses fechados entra no primeiro mês aberto. */
export function apropriar(valor, meses, inicio, primeiroMesAberto = null) {
  if (!Number.isInteger(meses) || meses < 1 || meses > 60) throw new Error("Meses entre 1 e 60");
  const linhas = dividir(valor, Array(meses).fill(1)).map((v, k) => ({ competencia: mesMais(inicio, k), valor: v }));
  if (!primeiroMesAberto) return linhas;
  const atraso = linhas.filter((l) => l.competencia < primeiroMesAberto).reduce((s, l) => s + l.valor, 0);
  const abertas = linhas.filter((l) => l.competencia >= primeiroMesAberto);
  if (!atraso) return abertas;
  const alvo = abertas.find((l) => l.competencia === primeiroMesAberto);
  if (alvo) alvo.valor += atraso;
  else abertas.unshift({ competencia: primeiroMesAberto, valor: atraso, ajuste: true });
  return abertas;
}

/** Grade rateio × competência: é o que vai para fin_titulo_apropriacoes. */
export function grade(total, linhas, meses, inicio, primeiroMesAberto) {
  return ratear(total, linhas).flatMap((l) =>
    apropriar(l.valorFinal, meses, inicio, primeiroMesAberto).map((a) => ({ conta: l.conta, centro: l.centro, ...a })),
  );
}
```

Testes que já passam com este código:
- 70/30 de R$ 1.000,00;
- 33,33% × 3 de R$ 1.000,01 com soma exata;
- valor fixo + percentual do resto;
- recusa de rateio que não fecha, que passa de 100% ou cujos valores fixos passam do total;
- IPTU ÷ 12;
- R$ 1.000,00 ÷ 12 com centavos exatos;
- lançamento em março com janeiro e fevereiro fechados;
- virada de ano;
- grade de 2 filiais × 12 meses.

Esses testes entram em `src/modules/financeiro/core/rateio.test.ts` no B2.

---

## 5. Motor de precificação

### 5.1 O que ele responde

1. "Quanto devo cobrar por este procedimento para ter X% de margem?"
2. "Com o preço que pratico, ou com o que o convênio paga, qual é a minha margem de verdade?"
3. "Qual o menor preço sem prejuízo?" e "Qual o maior desconto que posso dar?"
4. "Quanto cobrar num pacote de N sessões, e até quanto de desconto?"
5. "Se eu publicar esta tabela nova, quanto muda a receita do mês, pelo volume real?"

### 5.2 As peças do custo

| Peça | Como entra | De onde vem o dado |
|---|---|---|
| **Insumos e materiais** | Σ quantidade × custo unitário × (1 + perda) | cadastro de insumos; estoque do ERP quando existir (`/api/estoque`) |
| **Sala e estrutura** | minutos (procedimento + preparo e limpeza) × custo por minuto | custo fixo do mês (aluguel, pessoal de apoio, energia, sistemas — vem da DRE) ÷ minutos produtivos (salas × dias × horas × ocupação-alvo). Salas já cadastradas em Relatório › Ocupação |
| **Repasse ao profissional** | **fixo** → entra no custo; **percentual** → entra nos encargos sobre o preço | regras de repasse (fase Saúde) |
| **Impostos sobre a receita** | % efetivo sobre o preço | regime da entidade (§5.7) |
| **Taxa de cartão (MDR)** | média ponderada pelo mix de formas de pagamento | participação de cada forma nas baixas reais; taxa do contrato da adquirente |
| **Perda** | inadimplência (particular) ou glosa esperada (convênio), % sobre o preço | aging e glosas reais |
| **Margem desejada** | % líquido sobre o preço | decisão da gestão |

### 5.3 Fórmulas

```
C  = insumos + sala + repasse_fixo + outros custos diretos          (R$ por atendimento)
E  = imposto% + MDR% + perda% + repasse% + comissão%                (encargos sobre o preço)
M  = margem líquida desejada sobre o preço

Preço                    P   = C ÷ (1 − E − M)
Preço mínimo (margem 0)  P0  = C ÷ (1 − E)
Margem real a um preço   m   = (P × (1 − E) − C) ÷ P
Desconto máximo          d   = 1 − P0 ÷ P
Markup sobre o custo     k   = P ÷ C − 1          (para quem pensa "custo + X%")
Se 1 − E − M ≤ 0: não existe preço que feche a conta → o motor avisa, não calcula.
```

Exemplo (calculado com o código da §5.4):

| Item | Valor |
|---|---|
| Insumos | R$ 18,00 |
| Sala: 30 min + 10 de preparo × R$ 1,52/min (R$ 45 mil/mês ÷ 3 salas × 22 dias × 10 h × 75% de ocupação) | R$ 60,61 |
| **C** | **R$ 78,61** |
| Simples Nacional, Anexo III, receita de 12 meses R$ 1,2 mi (fator R 33%) → alíquota efetiva | 13,03% |
| MDR médio (30% Pix, 20% débito a 1%, 50% crédito a 2,9%) | 1,65% |
| Inadimplência | 1% |
| Repasse ao médico | 40% do preço |
| **E** | **55,68%** |
| Margem desejada | 15% |
| **Preço** = 78,61 ÷ (1 − 0,5568 − 0,15), arredondado para cima até R$ 10 | **R$ 270,00** (margem real 15,2%) |
| Preço mínimo sem prejuízo | R$ 177,37 |
| **O mesmo atendimento pelo convênio que paga R$ 120** (sem MDR, glosa esperada 5%) | **margem −23,5%** |

A última linha é o tipo de resposta que nenhuma planilha da clínica dá hoje: o convênio paga menos do que o atendimento custa.

### 5.4 Código de referência (JavaScript puro, centavos e pontos-base)

Vai para `src/modules/financeiro/core/pricing.ts` (TypeScript, com testes que reproduzem a tabela acima).

```js
const BP = 10_000; // 100% em pontos-base

/** Custo da sala por minuto, em centavos (com fração). */
export function custoSalaPorMinuto({ custoFixoMensal, salas, diasMes, horasDia, ocupacaoBp }) {
  const minutos = (salas * diasMes * horasDia * 60 * ocupacaoBp) / BP;
  if (minutos <= 0) throw new Error("Capacidade zero: confira salas, dias, horas e ocupação.");
  return custoFixoMensal / minutos;
}

/** Taxa de cartão média ponderada pelo mix de formas de pagamento. */
export function mdrMedioBp(mix /* [{ participacaoBp, mdrBp }] */) {
  return Math.round(mix.reduce((s, m) => s + m.participacaoBp * m.mdrBp, 0) / BP);
}

/** Preço de um procedimento, com o rastro de como foi calculado. */
export function precoProcedimento(p) {
  const trace = [];
  const insumos = p.insumos.reduce((s, i) => s + Math.round(i.qtd * i.custoUnit * (1 + (i.perdaBp ?? 0) / BP)), 0);
  trace.push({ passo: "Insumos", centavos: insumos });

  const minutos = p.duracaoMin + (p.preparoMin ?? 0);
  const sala = Math.round(minutos * p.custoMinutoSala);
  trace.push({ passo: `Sala e estrutura (${minutos} min)`, centavos: sala });

  const repasseFixo = p.repasse.tipo === "FIXO" ? p.repasse.valor : 0;
  if (repasseFixo) trace.push({ passo: "Repasse fixo", centavos: repasseFixo });

  const C = insumos + sala + repasseFixo + (p.outrosCustos ?? 0);
  const E = p.impostoBp + p.mdrBp + p.perdaBp + (p.repasse.tipo === "PERCENTUAL" ? p.repasse.valor : 0) + (p.comissaoBp ?? 0);
  trace.push({ passo: "Encargos sobre o preço", bp: E });

  const divisor = BP - E - p.margemBp;
  if (divisor <= 0) return { ok: false, erro: "Encargos e margem somam 100% ou mais: não existe preço que feche a conta.", C, E, trace };

  const calculado = Math.ceil((C * BP) / divisor);
  const arred = p.arredondarPara ?? 100; // centavos: 100 = R$ 1, 1000 = R$ 10
  const preco = Math.ceil(calculado / arred) * arred;
  const precoMinimo = Math.ceil((C * BP) / (BP - E));
  return { ok: true, C, E, precoCalculado: calculado, preco, precoMinimo, margemRealBp: margemBp(preco, C, E), descontoMaximoBp: Math.floor((1 - precoMinimo / preco) * BP), trace };
}

/** Margem líquida sobre o preço, a um preço dado (tabela própria ou do convênio). */
export function margemBp(preco, C, E) {
  return Math.round(((preco * (BP - E)) / BP - C) / preco * BP);
}
```

### 5.5 Pacotes de sessões

```js
/** Pacote de N sessões pago antecipado. O preço mínimo supõe que o paciente faz TODAS as
 *  sessões: sessão não usada pode ter de ser devolvida (Código de Defesa do Consumidor),
 *  então a "sessão que não acontece" nunca entra como lucro garantido. */
export function precoPacote({ sessoes, precoSessao, custoSessao, E, descontoBp, margemMinimaBp, parcelas = 1, mdrParceladoBp = 0 }) {
  const cheio = sessoes * precoSessao;
  const preco = Math.round((cheio * (BP - descontoBp)) / BP);
  const Ep = E + (parcelas > 1 ? mdrParceladoBp : 0);   // parcelado no cartão custa mais
  const custo = sessoes * custoSessao;
  const precoMinimo = Math.ceil((custo * BP) / (BP - Ep - margemMinimaBp));
  return {
    cheio,
    preco,
    margemBp: Math.round(((preco * (BP - Ep)) / BP - custo) / preco * BP),
    precoMinimo,
    descontoMaximoBp: Math.max(0, Math.floor((1 - precoMinimo / cheio) * BP)),
    // Receita é reconhecida por sessão realizada (competência), não no dia do pagamento.
    receitaPorSessao: Math.round(preco / sessoes),
  };
}
```

Regras do pacote:
- **validade** e política de cancelamento no contrato. O sistema guarda a versão do texto aceito pelo paciente;
- a **receita entra na DRE por sessão realizada**, não no pagamento. O pagamento antecipado é um adiantamento de cliente, fora da DRE até a sessão acontecer;
- **parcelado no cartão** usa o MDR da quantidade de parcelas, e a antecipação, se a clínica antecipa;
- o comparecimento real (o dado da agenda) aparece como **cenário** ("com 90% de comparecimento, a margem seria Y"), nunca como preço mínimo.

### 5.6 Tabela de preços versionada (ideia de Meteroid e Haute)

1. O sócio ou a gestão monta uma **versão rascunho** da tabela (procedimento × particular, com o preço calculado e o preço praticado).
2. Antes de publicar, o sistema mostra o **impacto**: o volume dos últimos 90 dias por procedimento (agenda ou ERP) × preço novo − preço atual = diferença de receita por mês, e as linhas com margem negativa.
3. Publicar grava **vigência** (`vigente_desde`). A tabela antiga fica para consulta e as anteriores nunca mudam.
4. Todo preço da tabela guarda o `trace` do cálculo da época. Quando alguém perguntar "por que este preço?", a resposta está gravada.

### 5.7 Impostos: parâmetros, nunca constantes no código

Tabelas **versionadas por vigência** (`fin_prec_regimes`), porque mudam por lei.

| Regime | Como o motor calcula o % sobre o preço | Observação |
|---|---|---|
| **Simples Nacional** | alíquota efetiva = (RBT12 × alíquota nominal − parcela a deduzir) ÷ RBT12. **Anexo III** se o fator R (folha de 12 meses ÷ receita de 12 meses) ≥ 28%; senão **Anexo V** | faixas do Anexo III: 6% / 11,2% / 13,5% / 16% / 21% / 33%; Anexo V: 15,5% / 18% / 19,5% / 20,5% / 23% / 30,5% |
| **Lucro Presumido (serviços)** | ISS do município (2% a 5%) + PIS 0,65% + COFINS 3% + IRPJ 15% × 32% + CSLL 9% × 32%, com adicional de IRPJ de 10% sobre a base que passar de R$ 20 mil/mês | **serviços hospitalares** podem usar presunção de 8% (IRPJ) e 12% (CSLL) quando cumprem os requisitos; quem decide é o contador |
| **Profissional PF (carnê-leão)** | tabela progressiva mensal sobre o rendimento menos o livro-caixa | recibo pelo **Receita Saúde** (aplicativo da Receita Federal para profissionais de saúde pessoa física) |
| **Reforma tributária (CBS/IBS)** | campo próprio na tabela de regime, por vigência | transição a partir de 2026; serviços de saúde têm redução de alíquota prevista. Entra como nova vigência quando o contador confirmar os números |

**Conferir com o contador da entidade antes de publicar qualquer tabela de preços.** O motor faz a conta com os parâmetros que receber e não decide enquadramento fiscal.

### 5.8 Reforma tributária: calcular, conferir o cadastro e reduzir imposto (01/12/2026)

#### O que a Receita publicou no GitHub

A organização `github.com/ReceitaFederal` tem três repositórios, todos com **licença MIT**: podemos usar código e dados, mantendo o aviso de copyright.

| Repositório | O que é | Como entra no Conecta |
|---|---|---|
| `calculadora-rtc-regime-regular` | API Java 25 + SQLite: calcula CBS, IBS e Imposto Seletivo do regime geral, gera e valida o grupo IBS/CBS do XML da NF-e e da NFS-e. Traz as **tabelas oficiais** em SQL versionado (75 scripts, base V0074 de 26/11/2026): CST, cClassTrib (202), NBS (1.237), NCM (15.162), percentuais de redução, alíquotas de referência por ente, fundamentação legal e o cruzamento **NBS × item da lista do ISS × cClassTrib** (1.677 linhas) | **As tabelas entram no nosso Postgres** (`fin_fiscal_*`), por um script que lê a última versão do repositório. As fórmulas ficam guardadas como expressões no banco: reescrevemos em TypeScript só os tratamentos que os nossos clientes usam. A API Java serve de **gabarito nos testes**: os mesmos casos têm de dar o mesmo valor |
| `calculadora-rtc-simples-nacional` | API Java: CBS e IBS para quem está no Simples, com atividades por anexo e fator R | Mesmo uso: tabelas e casos de teste |
| `calculadora-rtc-gerador-danfse` | Serviço em Go que gera o PDF (DANFSe) a partir do XML da NFS-e | Só se um dia emitirmos nota. Hoje a nota sai do ERP ou da prefeitura |

Não vamos rodar Java na Vercel. As tabelas e a lógica que interessam são pequenas; o resto (Imposto Seletivo, combustíveis, Zona Franca) não é do nosso público.

**O que as tabelas oficiais mostram para clínicas** (consultado na base V0074):
- **Consulta, especialidade, odontologia, fisioterapia, psicologia, enfermagem, exames de laboratório e imagem**: as NBS `1.2301…` levam ao **cClassTrib 200029** ("serviços de saúde humana", Anexo III da LC 214/2025), CST 200, com **redução de 60%** na CBS, no IBS estadual e no IBS municipal.
- **Profissões intelectuais**: cClassTrib 200052, redução de 30%. Na saúde humana, o certo é o 200029 (60%). Usar o 200052 numa consulta é pagar a mais.
- **Dispositivos médicos** (Anexo IV) têm 60% de redução, e **medicamentos registrados na Anvisa**, também 60% (200032). Em alguns casos de compra pública e emergência, a redução é de 100%.
- **Planos de saúde** (011002): alíquota uniforme reduzida, diferente da clínica. Isso conta para o convênio, não para a nota da clínica.
- **2026 é ano de teste**: CBS de 0,9% e IBS de 0,1% destacados na nota (tabela de alíquotas de referência). O cronograma dos anos seguintes fica numa tabela por vigência, nunca no código.

**Por que o Nibo não traz os campos novos:** ele guarda o lançamento financeiro, não a nota. Os campos da reforma (CST, cClassTrib, NBS, base, redução, vCBS, vIBS-UF, vIBS-Mun) estão no **XML da nota**. Por isso, a conferência lê o XML: da NFS-e nacional, do ERP ou enviado na caixa de entrada.

#### Três conferências (o que a gestão vê)

**1. O cadastro do serviço está certo?** É a conferência do item ou serviço, feita antes de emitir.
- Cada procedimento da clínica, ou serviço/produto de outra empresa, ganha uma **ficha fiscal** (`fin_itens_fiscais`): NBS, item da lista do ISS, cClassTrib e CST; para produto, NCM.
- O sistema confere a ficha com as tabelas oficiais (código abaixo) e aponta:
  - NBS que não existe ou venceu;
  - item do ISS que não combina com a NBS;
  - cClassTrib que **deixa de usar uma redução permitida**, com o valor pago a mais;
  - cClassTrib que **usa uma redução que não cabe**, com o risco de autuação.
- **Sugestão automática:** pelo nome do procedimento e pela especialidade, a IA propõe a NBS; a tabela oficial dá as classificações possíveis. O analista confirma uma vez por item, não nota a nota.

**2. A nota saiu como o cadastro manda?** É a conferência de cada nota emitida.
- O XML de cada nota emitida é lido (`fin_notas_fiscais` + `fin_nota_itens`) e cada item é comparado com a ficha.
- O sistema aponta:
  - nota sem o grupo IBS/CBS;
  - CST ou cClassTrib diferente da ficha;
  - base ou valor que não bate com a conta;
  - ISS retido que também foi pago no DAS.
- O valor recalculado sai das tabelas oficiais da data da nota.

**3. O imposto pago bate com o devido?** É a conferência da apuração.
- **Simples:** o sistema recalcula a alíquota efetiva pela receita bruta de 12 meses e pelo fator R (folha + pró-labore ÷ receita). Também confere a **segregação das receitas**: ISS retido, receita de produto monofásico e locação. Depois compara com o DAS pago, que é a baixa conciliada da guia.
- **Presumido:** confere IRPJ e CSLL na base presumida (8%/12% com equiparação hospitalar, 32% sem), além de PIS/COFINS até a extinção e do ISS.
- A diferença acima do limite vira achado (`fin_fiscal_achados`), com a evidência: notas, guia e conta.

#### Redução de imposto: simulações para o contador decidir

O sistema **calcula e mostra**; quem decide e executa é o contador. Cada oportunidade sai com o valor estimado, a premissa usada e o aviso "conferir com o contador".

| Oportunidade | Como o sistema identifica | Dado que usa |
|---|---|---|
| **Fator R** (Anexo V → III) | Calcula a folha que falta para 28% e compara a economia no DAS com o custo do pró-labore a mais. Exemplo dos testes: receita de 12 meses de R$ 1,2 mi e folha de 20% → mais R$ 8.000/mês de pró-labore → DAS R$ 72,6 mil menor no ano, custo estimado R$ 10,6 mil, **ganho de cerca de R$ 62 mil/ano** | DRE (receita), folha classificada no plano, DAS conciliado |
| **Redução de 60% da saúde** | Notas com cClassTrib sem redução numa NBS de saúde | XML das notas + ficha fiscal |
| **Equiparação hospitalar** (Presumido: base de 8% e 12% em vez de 32%) | Checklist: sociedade empresária, normas da Anvisa, procedimentos que se enquadram. Calcula a diferença | Receita por procedimento (agenda/ERP) |
| **Comparação anual de regime** (Simples × Presumido × Real) | Simula os três com a receita e a folha dos últimos 12 meses, antes de janeiro | DRE, folha, notas |
| **ISS retido pago duas vezes** | Nota com ISS retido pelo tomador e receita sem a segregação no DAS | XML + DAS |
| **Monofásico** (revenda de medicamento ou produto) | Receita de NCM monofásico sem a segregação de PIS/COFINS no Simples (até a extinção) | Notas de produto |
| **CBS/IBS fora do DAS** (opção do Simples na reforma) | Só faz sentido quando a maior parte dos clientes é empresa que aproveita crédito. O sistema mostra a parte da receita que vem de PJ (convênios e empresas) e a de PF | Contrapartes das notas |
| **Pró-labore × lucros** | Mostra quanto saiu como pró-labore e quanto como lucro no ano, para o contador conferir com a regra de tributação de dividendos em vigor | Movimentos nas contas de papel `PRO_LABORE` e `DISTRIBUICAO_LUCROS` |

#### Automação: o máximo sem perder controle

| Nível | O quê |
|---|---|
| **Automático, sem pedir** | Carga e atualização das tabelas oficiais da Receita (versão nova no GitHub → script → registro em `fin_fiscal_versoes`); leitura do XML de toda nota; recálculo de cada nota; conferência da ficha × tabela; cálculo do fator R e da alíquota efetiva todo mês; provisão do imposto do mês (§4.9 b); achados com impacto em R$ |
| **Sugere, o analista confirma uma vez** | NBS e cClassTrib de cada procedimento novo (IA + tabela oficial); segregação das receitas do mês; casar a guia paga com a apuração |
| **Mostra, o contador decide** | Troca de regime, mudança de pró-labore, opção de CBS/IBS fora do DAS, equiparação hospitalar, retificação de declaração |
| **Nunca** | Emitir guia, transmitir declaração, mudar o cadastro na prefeitura ou na Receita. É serviço do contador, com a senha dele |

#### Código de referência (JavaScript puro, testado com recortes reais das tabelas)

```js
const BP = 10_000;
const vigente = (linha, data) => linha.inicio <= data && (!linha.fim || data <= linha.fim);

/** Confere um serviço contra as tabelas oficiais (fin_fiscal_*). aliquotaRefBp = CBS + IBS na data. */
export function conferirServico({ nbs, itemLc116, cClassTrib, data, baseCentavos = 0 }, tabelas, aliquotaRefBp) {
  const achados = [];
  if (!nbs) return [{ nivel: "ERRO", regra: "NBS_AUSENTE", texto: "Serviço sem código NBS: a nota da reforma exige." }];
  if (!tabelas.nbs.some((n) => n.codigo === nbs && vigente(n, data)))
    return [{ nivel: "ERRO", regra: "NBS_INVALIDA", texto: `NBS ${nbs} não existe ou não vale em ${data}.` }];
  const opcoes = tabelas.classif.filter((c) => c.nbs === nbs && vigente(c, data));
  if (itemLc116 && opcoes.length && !opcoes.some((c) => c.itemLc116 === itemLc116)) {
    const itens = [...new Set(opcoes.map((c) => c.itemLc116))].join(", ");
    achados.push({ nivel: "ALERTA", regra: "LC116_NAO_COMBINA", texto: `Item ${itemLc116} da lista do ISS não combina com a NBS ${nbs} (esperado: ${itens}).` });
  }
  const esperados = [...new Set(opcoes.map((c) => c.cClassTrib))];
  if (!esperados.length) return achados;
  const red = (c) => tabelas.reducao[c] ?? 0;
  if (!cClassTrib) {
    achados.push({ nivel: "ERRO", regra: "CCLASSTRIB_AUSENTE", texto: `Sem classificação tributária. Para esta NBS: ${esperados.join(", ")}.` });
    return achados;
  }
  if (!esperados.includes(cClassTrib)) {
    const melhor = esperados.reduce((a, b) => (red(b) > red(a) ? b : a));
    const dif = red(melhor) - red(cClassTrib);
    const impacto = Math.round((baseCentavos * aliquotaRefBp * dif) / BP / BP);
    if (dif > 0) achados.push({ nivel: "ERRO", regra: "PAGANDO_A_MAIOR", impactoCentavos: impacto,
      texto: `Classificação ${cClassTrib} sem a redução de ${dif / 100}% que a NBS ${nbs} permite (${melhor}).` });
    else if (dif < 0) achados.push({ nivel: "RISCO", regra: "REDUCAO_INDEVIDA", impactoCentavos: -impacto,
      texto: `Classificação ${cClassTrib} dá redução maior que a prevista para a NBS ${nbs}: risco de autuação.` });
    else achados.push({ nivel: "ALERTA", regra: "CCLASSTRIB_DIVERGENTE", texto: `Classificação ${cClassTrib} não é a prevista para a NBS ${nbs}.` });
  }
  return achados;
}

/** Fator R: folha que falta para 28% e o ganho líquido no ano (custo do pró-labore a conferir). */
export function simularFatorR({ rbt12, folha12, custoProLaboreBp = 1100 }) {
  const fatorR = rbt12 > 0 ? folha12 / rbt12 : 0;
  const efetivaV = aliquotaEfetivaBp(rbt12, ANEXO_V);     // tabelas da §5.7
  const efetivaIII = aliquotaEfetivaBp(rbt12, ANEXO_III);
  if (fatorR >= 0.28) return { fatorR, anexo: "III", efetivaBp: efetivaIII, acao: null };
  const aumentoAno = Math.ceil(0.28 * rbt12) - folha12;
  const economiaDas = Math.round(((efetivaV - efetivaIII) * rbt12) / BP);
  const custoExtra = Math.round((aumentoAno * custoProLaboreBp) / BP);
  return { fatorR, anexo: "V", efetivaBp: efetivaV, efetivaIIIBp: efetivaIII, acao: {
    aumentoProLaboreMesCentavos: Math.ceil(aumentoAno / 12), economiaDasAnoCentavos: economiaDas,
    custoExtraAnoCentavos: custoExtra, ganhoLiquidoAnoCentavos: economiaDas - custoExtra, vale: economiaDas > custoExtra } };
}
```

Testes que já passam:
- consulta bem cadastrada (200029) sem achado;
- consulta em tributação integral → pagando a mais R$ 600 em R$ 100 mil (ano-teste);
- consulta como profissão intelectual → a mais R$ 300;
- 60% num serviço que não é de saúde → risco;
- odontologia (4.12) com NBS de clínica médica → item do ISS não combina;
- NBS ausente, NBS inválida e cClassTrib ausente;
- fator R no Anexo V com ganho líquido;
- fator R já no III.

**Cuidados:**
- Legislação e tabelas mudam. Por isso tudo é dado com vigência (`inicio`/`fim`) e a versão da base oficial usada fica gravada em cada achado.
- O texto de cada achado diz "conferir com o contador" e nunca afirma que a empresa deve; o sistema mostra a diferença e a evidência.

---

## 6. DDL PostgreSQL

Convenções, as mesmas das tabelas que já existem:
- prefixo `fin_` e nomes em português;
- `id text`: o Prisma gera cuid; o `DEFAULT` abaixo serve para quem rodar o SQL à mão;
- dinheiro `bigint` em centavos; percentual `int` em pontos-base;
- `timestamptz`;
- **RLS ligado em toda tabela**, exigido pela trava do CI. O app acessa pelo papel do servidor, e o RLS sem política fecha o acesso pela chave pública;
- multi-tenant por `entidade_id` em toda tabela de dado.

**Como isto vira código:** em cada fase, as tabelas da fase entram no `prisma/schema.prisma` e a migration sai de `prisma migrate diff`, sem tocar no banco. Os CHECKs, os índices parciais, os triggers e o RLS entram à mão no `migration.sql`, como foi feito em `20261129010000`. O usuário aplica a migration (`migrate deploy`). **Nunca** com banco *shadow* apontando para produção.

As tabelas `fin_escritorios`, `fin_membros`, `fin_entidades`, `fin_entidade_acessos`, `fin_plano_contas` e `fin_mapeamento_contas` **já existem**. Abaixo estão só as alterações nelas e as tabelas novas.

```sql
-- ════════════════════════════════════════════════════════════════════════════
-- 6.0  Ajustes no que já existe (módulo para outras empresas — §3.3)
-- ════════════════════════════════════════════════════════════════════════════
ALTER TABLE fin_entidades DROP CONSTRAINT fin_entidades_tipo_check;
ALTER TABLE fin_entidades ADD CONSTRAINT fin_entidades_tipo_check
  CHECK (tipo IN ('CLINICA_PJ','PROFISSIONAL_PF','PROFISSIONAL_PJ','EMPRESA_PJ','EMPRESA_PF'));
ALTER TABLE fin_entidades ADD COLUMN segmento text NOT NULL DEFAULT 'SAUDE'
  CHECK (segmento IN ('SAUDE','SERVICOS','COMERCIO','OUTRO'));

-- Um plano modelo por segmento (entidade_id NULL = modelo).
ALTER TABLE fin_plano_contas ADD COLUMN modelo text NOT NULL DEFAULT 'SAUDE';
DROP INDEX fin_plano_contas_modelo_codigo_key;
CREATE UNIQUE INDEX fin_plano_contas_modelo_codigo_key ON fin_plano_contas (modelo, codigo) WHERE entidade_id IS NULL;

-- Filiais com CNPJ, banco e fechamento próprios: entidades ligadas à matriz (§4.9 a).
ALTER TABLE fin_entidades ADD COLUMN grupo_id text REFERENCES fin_entidades(id);

-- Papel do sistema (§4.9 b): a automação procura a conta pelo papel, não pelo código.
-- A conta pode ser renomeada, movida e ganhar subcontas; só não pode ser apagada enquanto tiver papel.
ALTER TABLE fin_plano_contas ADD COLUMN papel_sistema text CHECK (papel_sistema IN (
  'IMPOSTO_SOBRE_RECEITA','IMPOSTO_SOBRE_LUCRO',
  'RETENCAO_ISS','RETENCAO_IRRF','RETENCAO_PIS','RETENCAO_COFINS','RETENCAO_CSLL','RETENCAO_INSS',
  'TARIFA_BANCARIA','TAXA_CARTAO','JUROS_PAGOS','JUROS_RECEBIDOS','DESCONTO_CONCEDIDO','DESCONTO_OBTIDO',
  'PRO_LABORE','DISTRIBUICAO_LUCROS'));
CREATE UNIQUE INDEX fin_plano_contas_papel_key
  ON fin_plano_contas (COALESCE(entidade_id, 'MODELO:' || modelo), papel_sistema) WHERE papel_sistema IS NOT NULL;

CREATE TABLE fin_entidade_modulos (
  entidade_id text NOT NULL REFERENCES fin_entidades(id) ON DELETE CASCADE,
  modulo text NOT NULL CHECK (modulo IN ('BPO_OPERACAO','PRECIFICACAO','COBRANCA','SAUDE_REPASSE','SAUDE_TISS')),
  ativo boolean NOT NULL DEFAULT true,
  ligado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (entidade_id, modulo)
);

-- ════════════════════════════════════════════════════════════════════════════
-- 6.1  Cadastros
-- ════════════════════════════════════════════════════════════════════════════
CREATE TABLE fin_centros_custo (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  entidade_id text NOT NULL REFERENCES fin_entidades(id),
  pai_id text REFERENCES fin_centros_custo(id),            -- árvore: empresa → filial → setor (§4.9 a)
  nome text NOT NULL,
  codigo text,
  tipo text NOT NULL CHECK (tipo IN ('EMPRESA','FILIAL','SETOR','UNIDADE','ESPECIALIDADE','PROFISSIONAL','SALA','PROJETO','ADMINISTRATIVO')),
  documento text,                                          -- CNPJ da filial, quando houver
  clinic_room_id text REFERENCES clinic_rooms(id) ON DELETE SET NULL,
  origem text NOT NULL DEFAULT 'CONECTA', origem_id text,
  ativo boolean NOT NULL DEFAULT true,
  UNIQUE NULLS NOT DISTINCT (entidade_id, pai_id, nome)    -- "Loja" pode repetir em filiais diferentes
);
CREATE INDEX fin_centros_custo_pai_idx ON fin_centros_custo (pai_id);

CREATE TABLE fin_profissionais (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  entidade_id text NOT NULL REFERENCES fin_entidades(id),
  nome text NOT NULL,
  nome_na_agenda text,                         -- casa com Appointment.doctorName
  bridge_medico_id int,                        -- MEDICOS do Firebird
  user_id text REFERENCES users(id),
  conselho text,                               -- "CRM-BA 12345"
  vinculo text CHECK (vinculo IN ('SOCIO','PJ','AUTONOMO_RPA','CLT')),
  documento_cifrado text, chave_pix_cifrada text,
  ativo boolean NOT NULL DEFAULT true,
  UNIQUE (entidade_id, bridge_medico_id)
);

CREATE TABLE fin_contrapartes (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  entidade_id text NOT NULL REFERENCES fin_entidades(id),
  tipo text NOT NULL CHECK (tipo IN ('PACIENTE','CLIENTE','CONVENIO','ADQUIRENTE','FORNECEDOR','PROFISSIONAL','ORGAO_PUBLICO','OUTRO')),
  nome text NOT NULL,
  documento text,                              -- CNPJ; CPF só cifrado
  contact_clinic_profile_id text REFERENCES contact_clinic_profiles(id) ON DELETE SET NULL,
  profissional_id text REFERENCES fin_profissionais(id),
  registro_ans text,
  prazo_recebimento_dias int,
  origem text NOT NULL DEFAULT 'CONECTA', origem_id text,
  UNIQUE (entidade_id, origem, origem_id)
);
CREATE INDEX fin_contrapartes_doc_idx ON fin_contrapartes (entidade_id, documento);

CREATE TABLE fin_contas_bancarias (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  entidade_id text NOT NULL REFERENCES fin_entidades(id),
  tipo text NOT NULL CHECK (tipo IN ('CORRENTE','POUPANCA','CAIXA_FISICO','ADQUIRENTE','APLICACAO','CARTAO_CREDITO')),
  banco_codigo text, agencia text, conta text,
  apelido text NOT NULL,
  saldo_inicial_centavos bigint NOT NULL DEFAULT 0,
  saldo_inicial_data date NOT NULL,
  origem text NOT NULL DEFAULT 'CONECTA', origem_id text,
  ativo boolean NOT NULL DEFAULT true
);

-- ════════════════════════════════════════════════════════════════════════════
-- 6.2  Títulos, rateio, parcelas (competência) e movimentos (caixa, append-only)
-- ════════════════════════════════════════════════════════════════════════════
CREATE TABLE fin_titulos (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  entidade_id text NOT NULL REFERENCES fin_entidades(id),
  natureza text NOT NULL CHECK (natureza IN ('RECEBER','PAGAR')),
  contraparte_id text REFERENCES fin_contrapartes(id),
  descricao text NOT NULL,
  documento_numero text,
  data_emissao date NOT NULL,
  data_competencia date NOT NULL,
  apropriacao_meses int NOT NULL DEFAULT 1 CHECK (apropriacao_meses BETWEEN 1 AND 60),  -- IPTU = 12 (§4.9 d)
  valor_centavos bigint NOT NULL CHECK (valor_centavos > 0),
  status text NOT NULL DEFAULT 'ABERTO' CHECK (status IN ('RASCUNHO','ABERTO','PARCIAL','QUITADO','CANCELADO')),
  etapa text NOT NULL DEFAULT 'RASCUNHO' CHECK (etapa IN (
    'RASCUNHO','AGUARDANDO_APROVACAO','REJEITADO','APROVADO','AGENDADO','PAGO','CONCILIADO','CANCELADO',
    'PREVISTO','FATURADO','A_LIQUIDAR','RECEBIDO',
    'GUIA_EMITIDA','LOTE_ENVIADO','PAGO_PARCIAL','GLOSADO','EM_RECURSO')),
  aprovado_por text REFERENCES users(id), aprovado_em timestamptz,
  aprovacao_regra text,                        -- 'ALCADA' | 'GESTOR' | 'SOCIO_DELEGADO'
  origem text NOT NULL DEFAULT 'CONECTA' CHECK (origem IN ('CONECTA','NIBO','ERP','AGENDA','TISS','DOCUMENTO','RECORRENCIA','PACOTE','IMPOSTO')),
  origem_id text,
  documento_id text,                           -- FK para fin_documentos (abaixo)
  appointment_id text REFERENCES appointments(id) ON DELETE SET NULL,
  bridge_ref text,
  cancelado_motivo text,
  versao int NOT NULL DEFAULT 1,
  criado_por text REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entidade_id, origem, origem_id)
);
CREATE INDEX fin_titulos_fila_idx ON fin_titulos (entidade_id, natureza, etapa);
CREATE INDEX fin_titulos_comp_idx ON fin_titulos (entidade_id, data_competencia);

CREATE TABLE fin_titulo_rateios (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  titulo_id text NOT NULL REFERENCES fin_titulos(id) ON DELETE CASCADE,
  conta_id text NOT NULL REFERENCES fin_plano_contas(id),
  centro_custo_id text REFERENCES fin_centros_custo(id),
  profissional_id text REFERENCES fin_profissionais(id),
  percentual_bp int CHECK (percentual_bp BETWEEN 1 AND 10000),  -- null = valor fixo; senão parte do resto (§4.9 c)
  valor_centavos bigint NOT NULL CHECK (valor_centavos > 0)     -- sempre gravado, já arredondado pelo maior resto
);
CREATE INDEX ON fin_titulo_rateios (titulo_id);

-- Competência dividida (§4.9 d): uma linha por rateio e por mês. A DRE por competência lê daqui.
CREATE TABLE fin_titulo_apropriacoes (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  entidade_id text NOT NULL REFERENCES fin_entidades(id),
  rateio_id text NOT NULL REFERENCES fin_titulo_rateios(id) ON DELETE CASCADE,
  competencia date NOT NULL CHECK (extract(day FROM competencia) = 1),
  valor_centavos bigint NOT NULL CHECK (valor_centavos > 0),
  ajuste_de_meses_fechados boolean NOT NULL DEFAULT false,
  UNIQUE (rateio_id, competencia)
);
CREATE INDEX fin_titulo_apropriacoes_comp_idx ON fin_titulo_apropriacoes (entidade_id, competencia);

-- Retenções na nota (§4.9 b): título guarda o bruto, parcela é o líquido.
CREATE TABLE fin_titulo_retencoes (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  titulo_id text NOT NULL REFERENCES fin_titulos(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('ISS','IRRF','PIS','COFINS','CSLL','INSS')),
  base_centavos bigint NOT NULL CHECK (base_centavos > 0),
  aliquota_bp int NOT NULL CHECK (aliquota_bp BETWEEN 0 AND 10000),
  valor_centavos bigint NOT NULL CHECK (valor_centavos >= 0),
  recolher_titulo_id text REFERENCES fin_titulos(id),   -- DARF/GPS gerado quando a empresa é quem retém
  UNIQUE (titulo_id, tipo)
);

-- Rateio padrão por conta (energia 70/30 já vem pronta).
CREATE TABLE fin_rateio_modelos (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  entidade_id text NOT NULL REFERENCES fin_entidades(id),
  nome text NOT NULL,
  conta_id text REFERENCES fin_plano_contas(id),   -- preenchido = sugerido ao escolher esta conta
  linhas jsonb NOT NULL,                           -- [{conta_id, centro_custo_id, bp | valor}]
  ativo boolean NOT NULL DEFAULT true,
  UNIQUE (entidade_id, nome)
);

CREATE TABLE fin_parcelas (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  titulo_id text NOT NULL REFERENCES fin_titulos(id),
  numero int NOT NULL,
  vencimento date NOT NULL,
  valor_centavos bigint NOT NULL CHECK (valor_centavos > 0),
  forma text CHECK (forma IN ('PIX','BOLETO','CARTAO_CREDITO','CARTAO_DEBITO','DINHEIRO','TRANSFERENCIA','CONVENIO','DEBITO_AUTOMATICO')),
  mdr_bp int,
  valor_liquido_previsto_centavos bigint,
  linha_digitavel text, pix_txid text, nsu text,
  status text NOT NULL DEFAULT 'ABERTA' CHECK (status IN ('ABERTA','PARCIAL','QUITADA','CANCELADA')),
  UNIQUE (titulo_id, numero)
);
CREATE INDEX fin_parcelas_aberto_idx ON fin_parcelas (vencimento) WHERE status IN ('ABERTA','PARCIAL');
CREATE UNIQUE INDEX fin_parcelas_linha_dig_key ON fin_parcelas (linha_digitavel) WHERE linha_digitavel IS NOT NULL; -- boleto duplicado

CREATE TABLE fin_movimentos (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  entidade_id text NOT NULL REFERENCES fin_entidades(id),
  conta_bancaria_id text NOT NULL REFERENCES fin_contas_bancarias(id),
  data_caixa date NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('BAIXA','TRANSFERENCIA','TARIFA','ANTECIPACAO','AJUSTE','ESTORNO','ADIANTAMENTO')),
  valor_centavos bigint NOT NULL CHECK (valor_centavos <> 0),     -- + entra, − sai
  parcela_id text REFERENCES fin_parcelas(id),
  principal_centavos bigint, juros_centavos bigint DEFAULT 0, multa_centavos bigint DEFAULT 0,
  desconto_centavos bigint DEFAULT 0, taxa_centavos bigint DEFAULT 0,
  transferencia_par_id text REFERENCES fin_movimentos(id),
  estorno_de_id text UNIQUE REFERENCES fin_movimentos(id),
  comprovante_documento_id text,
  descricao text,
  origem text NOT NULL DEFAULT 'CONECTA', origem_id text,
  criado_por text REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entidade_id, origem, origem_id)
);
CREATE INDEX fin_movimentos_conta_idx ON fin_movimentos (conta_bancaria_id, data_caixa);

CREATE TABLE fin_recorrencias (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  entidade_id text NOT NULL REFERENCES fin_entidades(id),
  natureza text NOT NULL CHECK (natureza IN ('RECEBER','PAGAR')),
  contraparte_id text REFERENCES fin_contrapartes(id),
  descricao text NOT NULL,
  valor_centavos bigint NOT NULL CHECK (valor_centavos > 0),
  frequencia text NOT NULL CHECK (frequencia IN ('MENSAL','BIMESTRAL','TRIMESTRAL','SEMESTRAL','ANUAL','SEMANAL')),
  dia_vencimento int CHECK (dia_vencimento BETWEEN 1 AND 31),   -- 31 = último dia do mês
  dia_util boolean NOT NULL DEFAULT false,                       -- empurra para o próximo dia útil
  rateio jsonb NOT NULL,                                         -- [{conta_id, centro_custo_id, bp}]
  inicio date NOT NULL, fim date,
  proxima_geracao date NOT NULL,
  ativa boolean NOT NULL DEFAULT true
);

-- ════════════════════════════════════════════════════════════════════════════
-- 6.3  Caixa de entrada, fluxo e aprovação (§4)
-- ════════════════════════════════════════════════════════════════════════════
CREATE TABLE fin_documentos (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  entidade_id text NOT NULL REFERENCES fin_entidades(id),
  canal text NOT NULL CHECK (canal IN ('WHATSAPP','PORTAL','UPLOAD','EMAIL','NIBO')),
  tipo text CHECK (tipo IN ('BOLETO','NFSE','NFE','RECIBO','COMPROVANTE','FATURA_CARTAO','CONTRATO','OUTRO')),
  storage_path text NOT NULL,
  sha256 text NOT NULL,
  enviado_por_user_id text REFERENCES users(id),
  enviado_por_telefone text,                   -- canal WhatsApp
  extraido jsonb,                              -- {valor, vencimento, linha_digitavel, cnpj_emissor, numero}
  confianca_bp int,
  status text NOT NULL DEFAULT 'RECEBIDO' CHECK (status IN ('RECEBIDO','LIDO','PENDENTE_INFO','CLASSIFICADO','DUPLICADO','DESCARTADO')),
  pendencia_texto text,
  titulo_id text REFERENCES fin_titulos(id),
  guarda_ate date,                             -- guarda legal (documento fiscal: 5 anos)
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entidade_id, sha256)
);
CREATE INDEX fin_documentos_fila_idx ON fin_documentos (entidade_id, status, created_at);
ALTER TABLE fin_titulos ADD CONSTRAINT fin_titulos_documento_fk FOREIGN KEY (documento_id) REFERENCES fin_documentos(id) ON DELETE SET NULL;
ALTER TABLE fin_movimentos ADD CONSTRAINT fin_movimentos_comprovante_fk FOREIGN KEY (comprovante_documento_id) REFERENCES fin_documentos(id) ON DELETE SET NULL;

CREATE TABLE fin_eventos (                     -- histórico de etapas (append-only)
  id bigserial PRIMARY KEY,
  entidade_id text NOT NULL REFERENCES fin_entidades(id),
  alvo text NOT NULL CHECK (alvo IN ('TITULO','DOCUMENTO','CONCILIACAO','FECHAMENTO','TABELA_PRECO')),
  alvo_id text NOT NULL,
  evento text NOT NULL,
  de text, para text,
  papel text NOT NULL,
  user_id text REFERENCES users(id),           -- null = SISTEMA
  motivo text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fin_eventos_alvo_idx ON fin_eventos (alvo, alvo_id, created_at);

CREATE TABLE fin_alcadas (
  entidade_id text PRIMARY KEY REFERENCES fin_entidades(id) ON DELETE CASCADE,
  aprova_sozinho_ate_centavos bigint NOT NULL DEFAULT 0,      -- 0 = tudo passa pelo gestor
  so_contraparte_conhecida boolean NOT NULL DEFAULT true,
  exige_2fa_acima_centavos bigint NOT NULL DEFAULT 1000000,   -- R$ 10 mil
  socio_aprova boolean NOT NULL DEFAULT false,                -- cliente delegou aprovação ao escritório
  updated_by text REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ════════════════════════════════════════════════════════════════════════════
-- 6.4  Conciliação
-- ════════════════════════════════════════════════════════════════════════════
CREATE TABLE fin_extrato_importacoes (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  conta_bancaria_id text NOT NULL REFERENCES fin_contas_bancarias(id),
  formato text NOT NULL CHECK (formato IN ('OFX','CSV','PDF','NIBO','API')),
  arquivo_nome text, arquivo_sha256 text,
  periodo_inicio date, periodo_fim date,
  saldo_final_banco_centavos bigint,           -- base da prova "diferença = 0"
  importado_por text REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conta_bancaria_id, arquivo_sha256)
);

CREATE TABLE fin_extrato_linhas (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  importacao_id text NOT NULL REFERENCES fin_extrato_importacoes(id),
  conta_bancaria_id text NOT NULL REFERENCES fin_contas_bancarias(id),
  fitid text NOT NULL,
  data date NOT NULL,
  valor_centavos bigint NOT NULL,
  descricao text, documento text, pix_e2e_id text,
  status text NOT NULL DEFAULT 'PENDENTE' CHECK (status IN ('PENDENTE','SUGERIDA','CONCILIADA','IGNORADA')),
  regra_id text,                               -- regra que sugeriu
  UNIQUE (conta_bancaria_id, fitid)
);
CREATE INDEX fin_extrato_pend_idx ON fin_extrato_linhas (conta_bancaria_id, data) WHERE status IN ('PENDENTE','SUGERIDA');

CREATE TABLE fin_regras_conciliacao (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  entidade_id text NOT NULL REFERENCES fin_entidades(id),
  nome text NOT NULL,
  ordem int NOT NULL DEFAULT 100,
  conta_bancaria_id text REFERENCES fin_contas_bancarias(id),  -- null = todas
  sentido text NOT NULL DEFAULT 'AMBOS' CHECK (sentido IN ('ENTRADA','SAIDA','AMBOS')),
  juncao text NOT NULL DEFAULT 'TODAS' CHECK (juncao IN ('TODAS','QUALQUER')),
  condicoes jsonb NOT NULL,                    -- [{campo, operador, valor}]
  acao text NOT NULL CHECK (acao IN ('SUGERIR_CONTA','IGNORAR')),
  conta_id text REFERENCES fin_plano_contas(id),
  centro_custo_id text REFERENCES fin_centros_custo(id),
  origem text NOT NULL DEFAULT 'MANUAL' CHECK (origem IN ('MANUAL','APRENDIDA')),
  ativa boolean NOT NULL DEFAULT false,        -- aprendida nasce desligada
  acertos int NOT NULL DEFAULT 0
);
ALTER TABLE fin_extrato_linhas ADD CONSTRAINT fin_extrato_linhas_regra_fk FOREIGN KEY (regra_id) REFERENCES fin_regras_conciliacao(id) ON DELETE SET NULL;

CREATE TABLE fin_conciliacoes (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  grupo_id text NOT NULL,                      -- N linhas ↔ M movimentos
  extrato_linha_id text REFERENCES fin_extrato_linhas(id),
  movimento_id text REFERENCES fin_movimentos(id),
  regra text NOT NULL CHECK (regra IN ('REFERENCIA','VALOR_DATA','TRANSPOSICAO','AGRUPAMENTO','REGRA','MANUAL','IA')),
  confianca_bp int,
  preparado_por text REFERENCES users(id),
  revisado_por text REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  desfeita_em timestamptz,
  CHECK (revisado_por IS NULL OR revisado_por <> preparado_por)
);
CREATE INDEX ON fin_conciliacoes (grupo_id);

-- ════════════════════════════════════════════════════════════════════════════
-- 6.5  Fechamento e bloqueio de período
-- ════════════════════════════════════════════════════════════════════════════
CREATE TABLE fin_fechamentos_mensais (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  entidade_id text NOT NULL REFERENCES fin_entidades(id),
  competencia char(7) NOT NULL CHECK (competencia ~ '^\d{4}-\d{2}$'),
  status text NOT NULL DEFAULT 'ABERTO' CHECK (status IN ('ABERTO','EM_FECHAMENTO','FECHADO','REABERTO')),
  fechado_por text REFERENCES users(id), fechado_em timestamptz,
  revisado_por text REFERENCES users(id),
  snapshot jsonb,
  reaberto_motivo text,
  UNIQUE (entidade_id, competencia)
);

CREATE TABLE fin_bloqueios_periodo (
  entidade_id text PRIMARY KEY REFERENCES fin_entidades(id) ON DELETE CASCADE,
  bloqueado_ate date NOT NULL,
  liberado_ate timestamptz,                    -- liberação temporária (≤ 24 h)
  liberado_motivo text,
  liberado_por text REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ════════════════════════════════════════════════════════════════════════════
-- 6.6  Precificação (§5)
-- ════════════════════════════════════════════════════════════════════════════
CREATE TABLE fin_prec_regimes (                -- parâmetros fiscais por vigência
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  entidade_id text NOT NULL REFERENCES fin_entidades(id),
  vigente_desde date NOT NULL,
  regime text NOT NULL CHECK (regime IN ('SIMPLES','PRESUMIDO','REAL','PF_CARNE_LEAO')),
  rbt12_centavos bigint,                       -- Simples
  folha12_centavos bigint,                     -- Simples: fator R
  iss_bp int,                                  -- Presumido
  presuncao_irpj_bp int DEFAULT 3200, presuncao_csll_bp int DEFAULT 3200,
  cbs_ibs_bp int,                              -- reforma tributária, quando houver
  aliquota_efetiva_bp int NOT NULL,            -- resultado gravado (com o cálculo em trace)
  trace jsonb NOT NULL,
  conferido_por_contador boolean NOT NULL DEFAULT false,
  UNIQUE (entidade_id, vigente_desde)
);

CREATE TABLE fin_prec_parametros (             -- custo fixo, capacidade, mix de pagamento
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  entidade_id text NOT NULL REFERENCES fin_entidades(id),
  vigente_desde date NOT NULL,
  custo_fixo_mensal_centavos bigint NOT NULL,  -- sugerido pela DRE (média 3 meses)
  salas int NOT NULL CHECK (salas > 0),
  dias_mes int NOT NULL CHECK (dias_mes BETWEEN 1 AND 31),
  horas_dia int NOT NULL CHECK (horas_dia BETWEEN 1 AND 24),
  ocupacao_bp int NOT NULL CHECK (ocupacao_bp BETWEEN 1 AND 10000),
  mix_pagamento jsonb NOT NULL,                -- [{forma, participacao_bp, mdr_bp}]
  perda_particular_bp int NOT NULL DEFAULT 0,
  margem_alvo_bp int NOT NULL DEFAULT 1500,
  UNIQUE (entidade_id, vigente_desde)
);

CREATE TABLE fin_prec_insumos (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  entidade_id text NOT NULL REFERENCES fin_entidades(id),
  nome text NOT NULL,
  unidade text NOT NULL,                       -- un, ml, par, caixa
  custo_unit_centavos bigint NOT NULL CHECK (custo_unit_centavos >= 0),
  perda_bp int NOT NULL DEFAULT 0,
  origem text NOT NULL DEFAULT 'CONECTA', origem_id text,   -- estoque do ERP
  ativo boolean NOT NULL DEFAULT true,
  UNIQUE (entidade_id, origem, origem_id)
);

CREATE TABLE fin_prec_procedimentos (          -- ficha técnica do procedimento
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  entidade_id text NOT NULL REFERENCES fin_entidades(id),
  nome text NOT NULL,
  codigo_tuss text,
  bridge_procedimento_id text,                 -- procedimento do ERP
  duracao_min int NOT NULL CHECK (duracao_min > 0),
  preparo_min int NOT NULL DEFAULT 0,
  repasse_tipo text CHECK (repasse_tipo IN ('PERCENTUAL','FIXO')),
  repasse_valor int,                           -- bp se PERCENTUAL; centavos se FIXO
  outros_custos_centavos bigint NOT NULL DEFAULT 0,
  ativo boolean NOT NULL DEFAULT true
);

CREATE TABLE fin_prec_procedimento_insumos (
  procedimento_id text NOT NULL REFERENCES fin_prec_procedimentos(id) ON DELETE CASCADE,
  insumo_id text NOT NULL REFERENCES fin_prec_insumos(id),
  quantidade numeric(12,4) NOT NULL CHECK (quantidade > 0),
  PRIMARY KEY (procedimento_id, insumo_id)
);

CREATE TABLE fin_prec_tabelas (                -- versão da tabela de preços
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  entidade_id text NOT NULL REFERENCES fin_entidades(id),
  nome text NOT NULL,                          -- "Particular 2027"
  status text NOT NULL DEFAULT 'RASCUNHO' CHECK (status IN ('RASCUNHO','PUBLICADA','ARQUIVADA')),
  vigente_desde date,
  impacto jsonb,                               -- simulação no volume dos últimos 90 dias
  publicada_por text REFERENCES users(id), publicada_em timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX fin_prec_tabela_vigente_key ON fin_prec_tabelas (entidade_id, nome, vigente_desde) WHERE status = 'PUBLICADA';

CREATE TABLE fin_prec_tabela_itens (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tabela_id text NOT NULL REFERENCES fin_prec_tabelas(id) ON DELETE CASCADE,
  procedimento_id text REFERENCES fin_prec_procedimentos(id),
  pacote_id text,                              -- FK abaixo
  preco_calculado_centavos bigint NOT NULL,
  preco_praticado_centavos bigint NOT NULL CHECK (preco_praticado_centavos > 0),
  margem_bp int NOT NULL,
  trace jsonb NOT NULL,                        -- como o preço foi calculado na época
  CHECK ((procedimento_id IS NULL) <> (pacote_id IS NULL))
);

CREATE TABLE fin_prec_pacotes (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  entidade_id text NOT NULL REFERENCES fin_entidades(id),
  nome text NOT NULL,
  procedimento_id text NOT NULL REFERENCES fin_prec_procedimentos(id),
  sessoes int NOT NULL CHECK (sessoes BETWEEN 2 AND 100),
  desconto_bp int NOT NULL DEFAULT 0 CHECK (desconto_bp BETWEEN 0 AND 9000),
  validade_dias int NOT NULL DEFAULT 180,
  parcelas_max int NOT NULL DEFAULT 1,
  politica_cancelamento text NOT NULL,         -- texto aceito pelo paciente (versão no contrato)
  ativo boolean NOT NULL DEFAULT true
);
ALTER TABLE fin_prec_tabela_itens ADD CONSTRAINT fin_prec_item_pacote_fk FOREIGN KEY (pacote_id) REFERENCES fin_prec_pacotes(id);

-- ════════════════════════════════════════════════════════════════════════════
-- 6.7  Pacote Saúde: repasse, guias e glosas (fase S)
-- ════════════════════════════════════════════════════════════════════════════
CREATE TABLE fin_regras_repasse (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  entidade_id text NOT NULL REFERENCES fin_entidades(id),
  profissional_id text NOT NULL REFERENCES fin_profissionais(id),
  procedimento text,                           -- TUSS ou nome; null = qualquer
  convenio_id text REFERENCES fin_contrapartes(id),   -- null = qualquer (particular incluso)
  tipo text NOT NULL CHECK (tipo IN ('PERCENTUAL','FIXO')),
  percentual_bp int, valor_fixo_centavos bigint,
  base text NOT NULL DEFAULT 'BRUTO' CHECK (base IN ('BRUTO','LIQUIDO')),
  gatilho text NOT NULL DEFAULT 'RECEBIDO' CHECK (gatilho IN ('FATURADO','RECEBIDO')),
  deduz_mdr boolean NOT NULL DEFAULT false,
  deduz_imposto_bp int NOT NULL DEFAULT 0,
  vigente_desde date NOT NULL, vigente_ate date,
  prioridade int NOT NULL DEFAULT 100,         -- a regra mais específica vence
  CHECK ((tipo = 'PERCENTUAL' AND percentual_bp IS NOT NULL) OR (tipo = 'FIXO' AND valor_fixo_centavos IS NOT NULL))
);

CREATE TABLE fin_repasses (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  entidade_id text NOT NULL REFERENCES fin_entidades(id),
  profissional_id text NOT NULL REFERENCES fin_profissionais(id),
  competencia char(7) NOT NULL,
  status text NOT NULL DEFAULT 'ABERTO' CHECK (status IN ('ABERTO','CONFERIDO','APROVADO','PAGO')),
  titulo_pagar_id text REFERENCES fin_titulos(id),
  UNIQUE (entidade_id, profissional_id, competencia)
);

CREATE TABLE fin_repasse_itens (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  repasse_id text NOT NULL REFERENCES fin_repasses(id) ON DELETE CASCADE,
  titulo_receber_id text REFERENCES fin_titulos(id),
  guia_id text,
  regra_id text NOT NULL REFERENCES fin_regras_repasse(id),
  base_centavos bigint NOT NULL,
  valor_centavos bigint NOT NULL,              -- negativo = estorno por glosa
  estorno_de_id text REFERENCES fin_repasse_itens(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE fin_guias_tiss (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  entidade_id text NOT NULL REFERENCES fin_entidades(id),
  convenio_id text NOT NULL REFERENCES fin_contrapartes(id),
  numero_guia text NOT NULL, lote text,
  data_atendimento date NOT NULL, data_envio date,
  profissional_id text REFERENCES fin_profissionais(id),
  valor_apresentado_centavos bigint NOT NULL,
  valor_pago_centavos bigint NOT NULL DEFAULT 0,
  valor_glosado_centavos bigint NOT NULL DEFAULT 0,
  titulo_id text REFERENCES fin_titulos(id),
  origem text NOT NULL DEFAULT 'CONECTA', origem_id text,
  UNIQUE (entidade_id, convenio_id, numero_guia)
);
ALTER TABLE fin_repasse_itens ADD CONSTRAINT fin_repasse_itens_guia_fk FOREIGN KEY (guia_id) REFERENCES fin_guias_tiss(id);

CREATE TABLE fin_glosas (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  guia_id text NOT NULL REFERENCES fin_guias_tiss(id),
  codigo_motivo_tiss text, motivo text,
  valor_centavos bigint NOT NULL CHECK (valor_centavos > 0),
  status text NOT NULL DEFAULT 'ABERTA' CHECK (status IN ('ABERTA','RECURSO','RECUPERADA','ACEITA')),
  prazo_recurso date,
  recuperado_centavos bigint NOT NULL DEFAULT 0
);

-- ════════════════════════════════════════════════════════════════════════════
-- 6.8  Auditoria e travas no banco
-- ════════════════════════════════════════════════════════════════════════════
CREATE TABLE fin_auditoria (                   -- append-only
  id bigserial PRIMARY KEY,
  entidade_id text,
  user_id text,
  tabela text NOT NULL,
  registro_id text NOT NULL,
  acao text NOT NULL CHECK (acao IN ('INSERT','UPDATE','DELETE')),
  antes jsonb, depois jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fin_auditoria_reg_idx ON fin_auditoria (tabela, registro_id, created_at);

-- Quem fez: a action abre a transação com  SELECT set_config('app.user_id', $1, true)
CREATE OR REPLACE FUNCTION fin_auditar() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r jsonb := to_jsonb(COALESCE(NEW, OLD));
BEGIN
  INSERT INTO fin_auditoria (entidade_id, user_id, tabela, registro_id, acao, antes, depois)
  VALUES (r->>'entidade_id', nullif(current_setting('app.user_id', true), ''), TG_TABLE_NAME, r->>'id', TG_OP,
          CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
          CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END);
  RETURN COALESCE(NEW, OLD);
END $$;

CREATE TRIGGER fin_titulos_audit AFTER INSERT OR UPDATE OR DELETE ON fin_titulos FOR EACH ROW EXECUTE FUNCTION fin_auditar();
CREATE TRIGGER fin_parcelas_audit AFTER INSERT OR UPDATE OR DELETE ON fin_parcelas FOR EACH ROW EXECUTE FUNCTION fin_auditar();
CREATE TRIGGER fin_alcadas_audit AFTER INSERT OR UPDATE OR DELETE ON fin_alcadas FOR EACH ROW EXECUTE FUNCTION fin_auditar();
CREATE TRIGGER fin_regras_repasse_audit AFTER INSERT OR UPDATE OR DELETE ON fin_regras_repasse FOR EACH ROW EXECUTE FUNCTION fin_auditar();
CREATE TRIGGER fin_prec_tabela_itens_audit AFTER INSERT OR UPDATE OR DELETE ON fin_prec_tabela_itens FOR EACH ROW EXECUTE FUNCTION fin_auditar();
CREATE TRIGGER fin_contas_bancarias_audit AFTER INSERT OR UPDATE OR DELETE ON fin_contas_bancarias FOR EACH ROW EXECUTE FUNCTION fin_auditar();

-- Livros que só crescem: movimento, evento e auditoria não mudam nem somem.
CREATE OR REPLACE FUNCTION fin_somente_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% é só de inclusão: corrija com um estorno', TG_TABLE_NAME;
END $$;
CREATE TRIGGER fin_movimentos_imutavel BEFORE UPDATE OR DELETE ON fin_movimentos FOR EACH ROW EXECUTE FUNCTION fin_somente_insert();
CREATE TRIGGER fin_eventos_imutavel BEFORE UPDATE OR DELETE ON fin_eventos FOR EACH ROW EXECUTE FUNCTION fin_somente_insert();
CREATE TRIGGER fin_auditoria_imutavel BEFORE UPDATE OR DELETE ON fin_auditoria FOR EACH ROW EXECUTE FUNCTION fin_somente_insert();

-- Mês fechado e período bloqueado recusam lançamento.
CREATE OR REPLACE FUNCTION fin_checar_periodo() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d date; b record;
BEGIN
  -- A coluna de data vem como argumento do gatilho: cada tabela tem a sua (data_caixa ou data_competencia).
  d := (to_jsonb(NEW) ->> TG_ARGV[0])::date;
  IF EXISTS (SELECT 1 FROM fin_fechamentos_mensais f
             WHERE f.entidade_id = NEW.entidade_id AND f.competencia = to_char(d, 'YYYY-MM') AND f.status = 'FECHADO') THEN
    RAISE EXCEPTION 'Mês % fechado: o ajuste entra no mês aberto', to_char(d, 'MM/YYYY');
  END IF;
  SELECT * INTO b FROM fin_bloqueios_periodo WHERE entidade_id = NEW.entidade_id;
  IF FOUND AND d <= b.bloqueado_ate AND (b.liberado_ate IS NULL OR b.liberado_ate < now()) THEN
    RAISE EXCEPTION 'Período bloqueado até %', to_char(b.bloqueado_ate, 'DD/MM/YYYY');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fin_titulos_periodo BEFORE INSERT OR UPDATE ON fin_titulos FOR EACH ROW EXECUTE FUNCTION fin_checar_periodo('data_competencia');
CREATE TRIGGER fin_movimentos_periodo BEFORE INSERT ON fin_movimentos FOR EACH ROW EXECUTE FUNCTION fin_checar_periodo('data_caixa');
CREATE TRIGGER fin_apropriacoes_periodo BEFORE INSERT OR UPDATE ON fin_titulo_apropriacoes FOR EACH ROW EXECUTE FUNCTION fin_checar_periodo('competencia');

-- As apropriações de cada linha do rateio somam o valor dela (fim da transação).
CREATE OR REPLACE FUNCTION fin_checar_apropriacao() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r text := COALESCE(NEW.rateio_id, OLD.rateio_id); soma bigint; valor bigint;
BEGIN
  SELECT valor_centavos INTO valor FROM fin_titulo_rateios WHERE id = r;
  IF valor IS NULL THEN RETURN NULL; END IF;
  SELECT COALESCE(sum(valor_centavos), 0) INTO soma FROM fin_titulo_apropriacoes WHERE rateio_id = r;
  IF soma <> valor THEN RAISE EXCEPTION 'Meses de competência (%) diferentes da linha do rateio (%)', soma, valor; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER fin_apropriacao_soma AFTER INSERT OR UPDATE OR DELETE ON fin_titulo_apropriacoes
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fin_checar_apropriacao();

-- Centro de custo: sem ciclo e pai da mesma empresa.
CREATE OR REPLACE FUNCTION fin_centro_valido() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.pai_id IS NULL THEN RETURN NEW; END IF;
  IF (SELECT entidade_id FROM fin_centros_custo WHERE id = NEW.pai_id) IS DISTINCT FROM NEW.entidade_id THEN
    RAISE EXCEPTION 'O centro pai é de outra empresa';
  END IF;
  IF EXISTS (
    WITH RECURSIVE sobe(id, pai_id) AS (
      SELECT id, pai_id FROM fin_centros_custo WHERE id = NEW.pai_id
      UNION SELECT c.id, c.pai_id FROM fin_centros_custo c JOIN sobe s ON c.id = s.pai_id)
    SELECT 1 FROM sobe WHERE id = NEW.id) THEN
    RAISE EXCEPTION 'Um centro de custo não pode ficar dentro dele mesmo';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fin_centros_custo_valido BEFORE INSERT OR UPDATE OF pai_id, entidade_id ON fin_centros_custo
  FOR EACH ROW EXECUTE FUNCTION fin_centro_valido();

-- Conta com papel do sistema não pode ser apagada (pode ser renomeada e movida).
CREATE OR REPLACE FUNCTION fin_conta_papel_protegida() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.papel_sistema IS NOT NULL THEN
    RAISE EXCEPTION 'A conta "%" tem o papel %: passe o papel para outra conta antes de apagar', OLD.nome, OLD.papel_sistema;
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER fin_plano_contas_papel BEFORE DELETE ON fin_plano_contas FOR EACH ROW EXECUTE FUNCTION fin_conta_papel_protegida();

-- Rateio soma o valor do título (checado no fim da transação).
CREATE OR REPLACE FUNCTION fin_checar_rateio() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t text := COALESCE(NEW.titulo_id, OLD.titulo_id); soma bigint; valor bigint;
BEGIN
  SELECT valor_centavos INTO valor FROM fin_titulos WHERE id = t;
  IF valor IS NULL THEN RETURN NULL; END IF;  -- título apagado (cascade)
  SELECT COALESCE(sum(valor_centavos), 0) INTO soma FROM fin_titulo_rateios WHERE titulo_id = t;
  IF soma <> valor THEN RAISE EXCEPTION 'Rateio (%) diferente do valor do título (%)', soma, valor; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER fin_rateio_soma AFTER INSERT OR UPDATE OR DELETE ON fin_titulo_rateios
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fin_checar_rateio();

-- ════════════════════════════════════════════════════════════════════════════
-- 6.9  Fiscal da reforma (§5.8). Tabelas fin_fiscal_* = dados abertos da Receita (MIT),
--      iguais para todos: sem entidade_id, carregadas por script, só leitura para o app.
-- ════════════════════════════════════════════════════════════════════════════
-- F1 FEITA (01/12/2026): migration 20261201090000_fin_fiscal_tabelas é a fonte da verdade.
-- Achado na base real: um cClassTrib tem mais de uma vigência (000001 muda de CST em 2027),
-- então a chave é (codigo, inicio) e a redução aponta para a vigência da classificação.
-- A Receita repete NBS×ISS×cClassTrib por indicador de operação: 3.280 linhas viram 2.214.
CREATE TABLE fin_fiscal_versoes (
  versao int PRIMARY KEY,                     -- VERSAO_BASE_DADO (74 = "V0074", 26/11/2026)
  codigo text NOT NULL,
  publicada_em date NOT NULL,
  descricao text,
  commit_origem text NOT NULL,                -- commit do repositório ReceitaFederal lido
  carregada_em timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE fin_fiscal_nbs (
  codigo text PRIMARY KEY,
  descricao text NOT NULL,
  item_lc116 text,
  inicio date NOT NULL, fim date
);
CREATE TABLE fin_fiscal_cclasstrib (
  codigo char(6) NOT NULL,
  inicio date NOT NULL, fim date,
  cst char(3) NOT NULL,
  descricao text NOT NULL,
  tipo_aliquota text,                          -- 'Padrão', 'Uniforme setorial', 'Sem alíquota'…
  nomenclatura text,                           -- 'NBS', 'NCM', 'NBS ou NCM', 'Não possui'
  PRIMARY KEY (codigo, inicio)
);
CREATE TABLE fin_fiscal_reducoes (
  cclasstrib char(6) NOT NULL,
  cclasstrib_inicio date NOT NULL,
  tributo text NOT NULL CHECK (tributo IN ('CBS','IBS_UF','IBS_MUN','IS')),
  percentual numeric(7,4) NOT NULL CHECK (percentual BETWEEN 0 AND 100),
  inicio date NOT NULL, fim date,
  PRIMARY KEY (cclasstrib, cclasstrib_inicio, tributo, inicio),
  FOREIGN KEY (cclasstrib, cclasstrib_inicio) REFERENCES fin_fiscal_cclasstrib(codigo, inicio) ON DELETE CASCADE
);
CREATE TABLE fin_fiscal_nbs_classificacao (    -- NBS × item da lista do ISS × cClassTrib
  nbs text NOT NULL REFERENCES fin_fiscal_nbs(codigo) ON DELETE CASCADE,
  item_lc116 text NOT NULL,
  cclasstrib char(6) NOT NULL,
  inicio date NOT NULL, fim date,
  PRIMARY KEY (nbs, item_lc116, cclasstrib, inicio)
);
CREATE TABLE fin_fiscal_aliquotas_ref (
  tributo text NOT NULL CHECK (tributo IN ('CBS','IBS_UF','IBS_MUN','IS')),
  ente text NOT NULL DEFAULT '',               -- '' = referência nacional; UF ou código IBGE do município
  aliquota numeric(7,4) NOT NULL,              -- em %, com 4 casas (0,9000 = 0,9%)
  inicio date NOT NULL, fim date,
  PRIMARY KEY (tributo, ente, inicio)
);

-- Ficha fiscal de cada serviço/produto da entidade (conferida uma vez, usada em toda nota).
CREATE TABLE fin_itens_fiscais (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  entidade_id text NOT NULL REFERENCES fin_entidades(id),
  tipo text NOT NULL CHECK (tipo IN ('SERVICO','PRODUTO')),
  nome text NOT NULL,
  procedimento_id text REFERENCES fin_prec_procedimentos(id),
  nbs text REFERENCES fin_fiscal_nbs(codigo),
  ncm text,
  item_lc116 text,
  cclasstrib char(6),                          -- conferido contra fin_fiscal_cclasstrib vigente na data
  cnae text,
  sugerido_por text CHECK (sugerido_por IN ('IA','TABELA','ANALISTA','ERP')),
  conferido_por text REFERENCES users(id), conferido_em timestamptz,
  UNIQUE (entidade_id, tipo, nome)
);

-- Notas emitidas e recebidas, lidas do XML (F3, migration 20261201150000_fin_notas_fiscais).
-- Hoje: NFS-e nacional por upload. Depois: ADN, ERP, NF-e. Tomador PF fica só como 'PF' (sem
-- CPF nem nome do paciente) e o XML não é guardado. Ligações com título, contraparte e documento
-- entram quando essas tabelas existirem.
CREATE TABLE fin_notas_fiscais (
  id text PRIMARY KEY,
  entidade_id text NOT NULL REFERENCES fin_entidades(id) ON DELETE CASCADE,
  direcao text NOT NULL DEFAULT 'EMITIDA' CHECK (direcao IN ('EMITIDA','RECEBIDA')),
  modelo text NOT NULL CHECK (modelo IN ('NFSE','NFE','NFCE')),
  origem text NOT NULL DEFAULT 'UPLOAD' CHECK (origem IN ('UPLOAD','ADN','ERP')),
  chave text NOT NULL,
  numero text,
  emissao date NOT NULL, competencia date,
  tomador_tipo text CHECK (tomador_tipo IN ('PF','PJ','EXTERIOR')),
  tomador_documento text, tomador_nome text,     -- só de empresa
  valor_total_centavos bigint NOT NULL,
  iss_centavos bigint NOT NULL DEFAULT 0, iss_retido boolean NOT NULL DEFAULT false,
  cbs_centavos bigint NOT NULL DEFAULT 0, ibs_uf_centavos bigint NOT NULL DEFAULT 0, ibs_mun_centavos bigint NOT NULL DEFAULT 0,
  tem_grupo_ibscbs boolean NOT NULL,
  situacao text NOT NULL DEFAULT 'NORMAL' CHECK (situacao IN ('NORMAL','CANCELADA','SUBSTITUIDA')),
  importada_por_user_id text, created_at timestamp NOT NULL DEFAULT now(), updated_at timestamp NOT NULL,
  UNIQUE (entidade_id, chave)
);
CREATE INDEX ON fin_notas_fiscais (entidade_id, emissao);

CREATE TABLE fin_nota_itens (
  id text PRIMARY KEY,
  nota_id text NOT NULL REFERENCES fin_notas_fiscais(id) ON DELETE CASCADE,
  numero int NOT NULL,
  item_fiscal_id text REFERENCES fin_itens_fiscais(id) ON DELETE SET NULL,
  descricao text,
  nbs text, ncm text, item_lc116 text, cst char(3), cclasstrib char(6),
  base_centavos bigint NOT NULL,
  aliquota_cbs_bp int, aliquota_ibs_uf_bp int, aliquota_ibs_mun_bp int,   -- como veio na nota
  reducao_cbs_bp int, reducao_ibs_uf_bp int, reducao_ibs_mun_bp int,
  cbs_centavos bigint NOT NULL DEFAULT 0, ibs_uf_centavos bigint NOT NULL DEFAULT 0, ibs_mun_centavos bigint NOT NULL DEFAULT 0,
  UNIQUE (nota_id, numero)
);

-- Achados das três conferências e das simulações de redução (§5.8).
CREATE TABLE fin_fiscal_achados (
  id text PRIMARY KEY,
  entidade_id text NOT NULL REFERENCES fin_entidades(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('CADASTRO','NOTA','APURACAO','OPORTUNIDADE')),
  regra text NOT NULL,                         -- PAGANDO_A_MAIOR, SEM_GRUPO_IBSCBS, VALOR_DIVERGENTE, FATOR_R…
  nivel text NOT NULL CHECK (nivel IN ('ERRO','RISCO','ALERTA','OPORTUNIDADE')),
  competencia char(7),
  item_fiscal_id text REFERENCES fin_itens_fiscais(id) ON DELETE SET NULL,
  nota_id text REFERENCES fin_notas_fiscais(id) ON DELETE CASCADE,
  texto text NOT NULL,
  impacto_centavos bigint,                     -- paga a mais, diferença de valor ou risco (sempre positivo)
  premissas jsonb NOT NULL DEFAULT '{}',
  base_fiscal_versao int,                      -- fin_fiscal_versoes.versao usada
  status text NOT NULL DEFAULT 'ABERTO' CHECK (status IN ('ABERTO','COM_CONTADOR','RESOLVIDO','DESCARTADO')),
  resolvido_por_user_id text, resolvido_em timestamp, nota_resolucao text,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX ON fin_fiscal_achados (entidade_id, status, tipo);
CREATE INDEX ON fin_fiscal_achados (nota_id);

-- ════════════════════════════════════════════════════════════════════════════
-- 6.10 RLS em todas (a trava do CI exige no mesmo arquivo do CREATE TABLE)
-- ════════════════════════════════════════════════════════════════════════════
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY[
    'fin_entidade_modulos','fin_centros_custo','fin_profissionais','fin_contrapartes','fin_contas_bancarias',
    'fin_titulos','fin_titulo_rateios','fin_titulo_apropriacoes','fin_titulo_retencoes','fin_rateio_modelos',
    'fin_parcelas','fin_movimentos','fin_recorrencias',
    'fin_documentos','fin_eventos','fin_alcadas',
    'fin_extrato_importacoes','fin_extrato_linhas','fin_regras_conciliacao','fin_conciliacoes',
    'fin_fechamentos_mensais','fin_bloqueios_periodo',
    'fin_prec_regimes','fin_prec_parametros','fin_prec_insumos','fin_prec_procedimentos','fin_prec_procedimento_insumos',
    'fin_prec_tabelas','fin_prec_tabela_itens','fin_prec_pacotes',
    'fin_regras_repasse','fin_repasses','fin_repasse_itens','fin_guias_tiss','fin_glosas','fin_auditoria',
    'fin_fiscal_versoes','fin_fiscal_nbs','fin_fiscal_cclasstrib','fin_fiscal_reducoes','fin_fiscal_nbs_classificacao',
    'fin_fiscal_aliquotas_ref','fin_itens_fiscais','fin_notas_fiscais','fin_nota_itens','fin_fiscal_achados']
  LOOP EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t); END LOOP;
END $$;
```

Observação para a trava do CI: ela procura `ENABLE ROW LEVEL SECURITY` **por tabela**. Nas migrations reais, vale escrever uma linha `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;` por tabela em vez do bloco `DO`, ou ajustar a trava para entender o bloco.

---

## 7. Roteiro em entregas pequenas

Cada entrega termina no ar, com testes, e o usuário aplica a migration quando houver.

### Agora (sem dependência externa)

| # | Entrega | Pronto quando |
|---|---|---|
| **S0** | Verificação em duas etapas para BPO e gestor (tela e obrigatoriedade) | login BPO de teste só entra com código |
| **M0** | Módulo com fronteira: `src/lib/fin` → `src/modules/financeiro/core`, trava de importação no CI, `segmento` + plano modelo por segmento + `fin_entidade_modulos` | testes verdes; a trava falha se `core` importar código de clínica |
| **P1** | Precificação, cálculo: `pricing.ts` + testes que reproduzem a tabela da §5.3; tabelas `fin_prec_regimes` e `fin_prec_parametros` | o exemplo da §5.3 sai igual no teste |
| **P2** | Ficha técnica do procedimento (insumos, minutos, repasse) e calculadora em `/bpo/[ent]/precificacao` e no Relatório da clínica, com o rastro do cálculo | gestão da demo calcula o preço de 3 procedimentos |
| **P3** | Custo fixo sugerido pela DRE (média de 3 meses) e mix de pagamento pelas baixas reais | parâmetros preenchidos sozinhos na Santa Clara (até ago/26) |
| **P4** | Convênio × custo: margem por procedimento com o valor que cada convênio paga (guias do ERP) | lista "convênios que pagam menos que o custo" |
| **P5** | Pacotes | pacote de 10 sessões com desconto máximo |
| **P6** | Tabela versionada + simulação de impacto + publicar | publicar mostra diferença de receita e linhas com margem negativa |

### Fase BPO (telas e exportação do Nibo vistas, §2.3 e §2.4)

| # | Entrega | Pronto quando |
|---|---|---|
| B1 ✅ 01/12 | Cadastros: contas bancárias, contrapartes, centros de custo **em árvore** (empresa → filial → setor), grupo de entidades para filiais com CNPJ próprio, papéis do sistema no plano de contas | analista cadastra um cliente com 2 filiais e setores; DRE da filial soma os setores |
| B2 ✅ 01/12 | Títulos a pagar manuais com **rateio por % ou valor** (rateio padrão por conta) e **competência dividida em meses** (`rateio.ts`, §4.9) + `workflow.ts` + alçada + portal `/financeiro/aprovar` | IPTU de 12 meses aparece 1/12 por mês na DRE; energia 70/30 fecha no centavo; gestor de teste aprova pelo celular |
| B3 ✅ 01/12 | Caixa de entrada: upload e foto no portal, depois WhatsApp; extração (linha digitável por algoritmo, XML de NFS-e, IA no resto) | boleto por foto vira título em rascunho com os dados certos |
| B4 | Baixa em lote na própria linha (valor, data, conta) com desconto, comprovante, extrato OFX, conciliação manual e em lote + regras SE/ENTÃO por tipo (CNPJ/CPF, descrição, valor) + "bloquear saldo" por conta + prova "diferença = 0" | um mês real de um cliente conciliado com diferença zero |
| B5 | Recorrências, parcelas, contas a receber, régua de cobrança pelo WhatsApp | aluguel gerado sozinho; lembrete de parcela vencida enviado |
| B6 | `/bpo/hoje` e fechamento mensal com os três portões; o mês fechado guarda os extratos e o relatório gerado | mês de teste fechado e travado |
| B8 | Gestão vinda da planilha do consultor: lançamento obrigatório por conta (alerta na carteira), palavras-chave e rateio padrão por conta, metas por conta, DRE × mesmo mês do ano anterior, margem de contribuição, custo do cheque especial no "pior momento", quantidade de lançamentos na carteira | carteira acusa "aluguel não lançado"; DRE mostra a meta e o Δ% contra o ano anterior |
| B9 | Impostos automáticos (§4.9 b): provisão do imposto sobre a receita no mês da receita, retenções da NFS-e recebida, DARF/GPS a recolher quando a empresa retém | DRE de teste mostra o DAS no mês certo; guia do contador confere com diferença registrada |
| B7 | Importador do Nibo e migração cliente a cliente (mês em paralelo, diferença zero, corte por data) | primeiro cliente fora do Nibo |

### Fase Fiscal (reforma tributária, §5.8)

**Ordem decidida em 01/12:** F1–F3 feitas; a F4 espera a conciliação (B4), porque o DAS pago tem de vir da guia conciliada e não digitado. O núcleo do financeiro (B1 → B4) vem antes. As notas fiscais saíram do Fiscal e ganharam aba própria, "Notas fiscais" (Relatórios e BPO); na B3 a nota recebida vira título a pagar e a emitida casa com o recebimento.

**B1 feita em 01/12** (migration `20261201180000_fin_cadastros`, `src/lib/fin/cadastros.ts`, aba "Cadastros" em Relatórios e no BPO). Diferenças do DDL do §6.1: o CPF de contraparte não fica em `documento` (só CNPJ, numérico ou alfanumérico); vai cifrado em `cpf_cifrado` com os 2 últimos dígitos em `cpf_final`. Ainda não há `clinic_room_id`, `profissional_id` nem `contact_clinic_profile_id`; entram quando a B2/B3 precisar. Filial com CNPJ próprio é `fin_entidades.grupo_id` → matriz, some da carteira e é aberta pela matriz; filial sem CNPJ próprio é centro de custo do tipo Filial. O total de um centro soma os descendentes (`somarArvore`). Os papéis do plano modelo ficaram: 2.1 imposto sobre a receita, 3.3 taxa de cartão, 6 IR/CSLL, 7.3 distribuição de lucros; conta com papel não pode ser apagada (trigger).

**B2 feita em 01/12** (migration `20261201210000_fin_titulos_pagar`; `src/lib/fin/rateio.ts`, `workflow.ts`, `dre-titulos.ts`; aba "Contas a pagar" em Relatórios e no BPO; portal `/clinic/financeiro/aprovar`). O banco confere no fim da transação que o rateio fecha o valor do título e que os meses fecham cada linha (constraint triggers adiados), e recusa conta sintética, conta ou centro de outra empresa e boleto repetido. Diferenças do DDL do §6.2: sem `appointment_id`, `documento_id`, `bridge_ref` nem FKs para `users` (guardamos o id); `profissional_id` no rateio fica para o repasse; uma parcela por título (parcelado na B5). Gestão de clínica sem escritório lança e já aprova; com escritório, só aprova. A DRE soma as apropriações de títulos aprovados em diante (pagos ou não) às contas do ERP, mostra o "previsto, ainda não aprovado" fora do total; sem fechamento de mês até a B6, nada é empurrado para ajuste. Aprovar acima do limite pede o código do app (vale para o lote no "Aprovar todos").

**B2 conferida em 01/12** na clínica demo em produção: energia de R$ 1.000 em 70/30 (Filial Centro e Filial Sul) fechou R$ 700 + R$ 300 e virou rateio padrão da conta 4.2; o IPTU de R$ 1.200 em 12 meses (jan–dez/26), aprovado, aparece como -R$ 100 em cada mês da DRE comparativa (R$ 1.200 no ano), e a energia ainda em rascunho aparece como previsto fora do total. Correção f6170c0: a gestão sem escritório não tinha botão no rascunho; agora vê "Aprovar". O portal do celular abre, mas só lista contas enviadas pelo escritório: os cartões e o código no lote ficam para quando houver usuário BPO.

**B3 escrita em 02/12** (commit 50ea9b7; migration `20261202090000_fin_caixa_entrada`, testada em PGlite, aplicada em 01/12). A caixa fica no topo de Contas a pagar (Relatórios e BPO). Envio em dois passos: URL assinada para o bucket privado (pasta `fin/<entidade>/`), depois o servidor baixa, confere tamanho e SHA-256 e lê. Leitura: XML da NFS-e nacional (`lerNfses`), linha digitável por algoritmo (`boleto.ts`: módulo 10 dos campos, módulo 11 geral, fator de vencimento com o reinício de 22/02/2025, conta de consumo de 48 dígitos) e IA para foto e PDF (`caixa-ia.ts`, pelo portão LGPD; PDF registrado como não mascarável). A linha que a IA transcreve só vale se fechar os dígitos; o valor do algoritmo ou do XML vence o da IA (com aviso se diferirem). O mesmo arquivo não entra duas vezes (hash único por empresa); o mesmo boleto vira DUPLICADO se já estiver lançado ou na caixa. "Lançar conta" abre o formulário preenchido (fornecedor pelo CNPJ) e, ao salvar, o documento fica CLASSIFICADO com `titulo_id` e a conta tem `origem = DOCUMENTO`. Nota fiscal tem guarda até 5 anos. Quem envia: escritório e gestão; quem trata (pedir informação, descartar): escritório, ou a gestão sem escritório. Ainda não: canal WhatsApp (precisa do número oficial do escritório), e-mail, e a pergunta "pedir informação" ainda não sai por mensagem, fica só na tela. **B3 conferida em 01/12** na demo em produção (migration aplicada): XML de NFS-e recebida lido (R$ 300, fornecedor casado pelo CNPJ); foto de boleto lida pela IA com a linha digitável conferida pelos dígitos (R$ 350, vence 15/12/2026, confiança alta); "Lançar conta" abriu o formulário preenchido, o rateio padrão da 4.2 entrou e o documento virou conta; o mesmo arquivo é recusado e o mesmo boleto em outro arquivo vira Duplicado (fa821dd: o aviso agora diz "duplicado"); pedir informação, responder e descartar funcionam. Limitação: no PDF a IA lê valor, vencimento e quem cobra, mas não devolveu a linha digitável (confiança média); a conferência por dígitos no PDF fica para quando houver leitura do texto do PDF no servidor.

**Módulo Financeiro (01/12, 01e0d57).** O financeiro saiu de Relatórios e virou módulo próprio em `/clinic/financeiro`, com menu de seções no jeito do Nibo (Início, Caixa de entrada, Contas a pagar, Aprovar, Conciliação, Fluxo de caixa, DRE, Notas fiscais, Ficha fiscal, Cadastros), permissão `financeiro` só da gestão; os links antigos `?aba=` de Relatórios redirecionam.

**B4a escrita em 02/12** (commit b87c971; migration `20261202120000_fin_baixa_conciliacao`, testada em PGlite). Pagar em lote em Contas a pagar: marca as aprovadas, escolhe a conta bancária e a data, e cada conta tem valor pago, desconto e juros/multa (`baixa.ts`: principal = pago + desconto − juros − multa; menor que o que falta fica parcial). Estorno do pagamento lançado errado (movimento ESTORNO com sinal trocado; o movimento original nunca muda, trigger). Conciliação (`/clinic/financeiro?aba=conciliacao` e aba no BPO): importa OFX 1.x SGML e 2 XML (`ofx.ts`, CHARSET 1252, vírgula ou ponto decimal), FITID único por conta (sem FITID: data|valor|descrição|ordem), o mesmo arquivo não entra duas vezes. Sugestões (`conciliacao.ts`): 1º pagamento lançado de mesmo valor até 3 dias; 2º conta em aberto de mesmo valor até 7 dias do vencimento, nome do fornecedor na descrição sobe a confiança; empate vira "confira". Confirmar uma ou "sugestões fortes" (≥ 90%) em lote; conta em aberto vira pagamento com o valor e a data do banco (origem EXTRATO) já conciliado; tarifa e avulso pela própria linha; ignorar com motivo; desfazer. Prova "diferença = 0": saldo do último OFX × saldo inicial da conta + movimentos até a data, com o que explica a diferença. Revisor ≠ preparador vale com escritório; sem escritório a gestão paga e concilia. Fica para a B4b: regras SE/ENTÃO, "bloquear saldo" por conta e comprovante anexado ao pagamento. **B4a conferida em 01/12** na demo em produção (migration aplicada): aprovar Energia e Limpeza; pagar em lote IPTU + Limpeza (R$ 1.250 no IPTU recusado até pôr R$ 50 em juros/multa); estornar a Limpeza (voltou a Aprovado); OFX fictício do Itaú PJ (4 linhas, CHARSET 1252 com "SERVIÇOS" lido certo) → IPTU "forte" (pagamento lançado), Energia "confira" (conta em aberto, paga pelo extrato), tarifa e entrada avulsa → diferença zero (R$ 10.582,77 = R$ 10.582,77); IPTU e Energia viraram Conciliado; o mesmo arquivo é recusado; desfazer a Energia volta a Pago e o pagamento continua, reconciliar volta a zero. Ficaram na demo: a conta Itaú PJ conciliada em 01/12, os pagamentos do IPTU e da Energia, o estorno da Limpeza, a tarifa e o PIX avulso.

**B4b escrita em 01/12** (migration `20261203090000_fin_regras_bloqueio`, testada em PGlite). **Regras SE/ENTÃO** (`regras-conciliacao.ts`, tabela `fin_regras_conciliacao`): condições por descrição ou documento (contém/igual, sem diferenciar maiúscula nem acento), valor sem sinal (igual/maior/menor/entre) e CNPJ/CPF (acha os dígitos com ou sem pontuação na descrição ou no documento), até 5, todas ou qualquer; vale para entrada, saída ou ambas, numa conta ou em todas; ação lançar tarifa, lançar despesa (conta do plano, centro e fornecedor opcionais, descrição) ou ignorar. A primeira regra pela ordem vira a sugestão da linha sem par (confiança 90%, entra no lote das fortes); a regra é conferida de novo ao confirmar. "Despesa…" na linha: vira conta a pagar já aprovada (o dinheiro já saiu), paga pela linha e conciliada, com a caixa "criar regra" para as próximas. **Bloquear saldo** (`bloqueio.ts` + triggers): por conta bancária, até uma data passada (sugerida quando a diferença fecha em zero); nada entra, sai, é ignorado ou desconciliado até lá, o saldo inicial não muda e a importação deixa as linhas do período de fora. Bloquear: sócio, analista ou gestor sem escritório; desbloquear, voltar a data ou liberar por 1 a 24 h com motivo: sócio ou gestor sem escritório. **Comprovante**: foto ou PDF anexado ao pagamento em Contas a pagar (Storage privado, hash conferido, vira documento COMPROVANTE ligado à conta; o mesmo arquivo só é vinculado). O núcleo da baixa e da conciliação foi para `src/lib/fin/conciliacao-nucleo.ts` (só servidor). **B4b conferida em 01/12** na demo em produção (migration aplicada): regra "Tarifas" (descrição contém TARIFA → tarifa) criada pela tela; OFX fictício com 3 saídas (tarifa R$ 25, PIX contabilidade R$ 450, débito telefone R$ 199,90) → a tarifa veio como sugestão forte da regra; "Despesa…" na contabilidade (4.3, "Honorários contábeis") lançou, conciliou e criou a regra "CONTABILIDADE SILVA"; regra de despesa "Telefone VIVO" pela Nova regra virou sugestão forte; "Confirmar 2 sugestões fortes" → diferença zero (R$ 9.907,87); as duas despesas aparecem em Contas a pagar como Conciliado. Bloquear até 01/12 → desfazer recusado com a mensagem do bloqueio; liberar 1 h com motivo → desfazer passou e a linha voltou sugerindo o pagamento já lançado; reconciliar, encerrar liberação, desbloquear: tudo certo. Comprovante PNG anexado no IPTU com a conta bloqueada (link assinado abre o arquivo); o mesmo arquivo no pagamento da Energia só foi vinculado. Ficaram na demo: 3 regras, as 3 linhas novas conciliadas, as despesas da contabilidade e do telefone, os comprovantes do IPTU e da Energia; conta Itaú PJ desbloqueada. Ajustes pequenos anotados: a seção de regras fecha depois de salvar; o "Despesa…" lista também contas de receita; o texto sugerido da regra leva "PIX ENVIADO".

| # | Entrega | Pronto quando |
|---|---|---|
| F1 ✅ 01/12 | Tabelas oficiais da Receita em `fin_fiscal_*`: script que lê a última versão do repositório `calculadora-rtc-regime-regular` (MIT), grava a versão e é rodado pelo usuário (`scripts/fin-fiscal-carga.ts`); gabarito conferido antes de gravar | NBS de consulta clínica devolve 200029 com 60%; versão 74 registrada |
| F2 ✅ 01/12 (conferida na demo) | Ficha fiscal por procedimento (Relatórios › Fiscal e aba Fiscal do BPO): sugestão pelo nome + TUSS (regras, sem IA por enquanto), salvar = conferir, `conferirServico` com impacto por R$ 1.000 | os procedimentos da demo têm ficha conferida; um 000001 de propósito vira "pagando a mais" |
| F3 ✅ 01/12 (NFS-e por upload) | Leitura do XML da NFS-e nacional (`lerNfses`, estrutura do XSD oficial `tiposComplexos_v1.01`), recálculo de CBS, IBS-UF e IBS-Mun pela tabela da data da nota e achados por nota em `fin_fiscal_achados` (sem grupo IBS/CBS, CST × cClassTrib, alíquota, base > serviço, valor divergente, pagando a mais, ficha divergente). Falta: NF-e, ADN nacional e ERP | nota de teste sem grupo IBS/CBS acusada; valor recalculado igual ao da calculadora |
| F4 (depois da B4) | Apuração do Simples (alíquota efetiva, fator R, segregação) × DAS conciliado; Presumido com equiparação hospitalar | diferença de DAS de teste acusada com evidência |
| F5 | Painel de oportunidades (fator R, regime, equiparação, ISS retido, monofásico, CBS/IBS fora do DAS) com "conferir com o contador" | simulação de fator R da Santa Clara (dados até ago/26) |

### Fase Saúde

| # | Entrega |
|---|---|
| H1 | Repasse médico: regras, extrato do profissional, aprovação, título a pagar |
| H2 | Guias TISS e glosas, com estorno do repasse por glosa e prazo médio por convênio |
| H3 | NFS-e (PJ) e Receita Saúde (PF) **por parceiro**; nunca integração própria com prefeitura |

### Anotado para depois (pedidos de 01/12/2026)

- **V1. Análise de vendas para a gestão.** Pergunta: qual procedimento, serviço ou produto vai bem ou mal, e onde focar?
  - **Curva ABC** por procedimento, médico, convênio e unidade.
  - **Margem por procedimento**, com o custo do motor de preço (§5). Volume alto com margem baixa aparece separado de volume baixo com margem alta.
  - **Tendência e sazonalidade**: mês contra mês e contra o mesmo mês do ano anterior.
  - **Ticket médio**, retorno, cancelamento e falta (a agenda do Conecta já tem os dados).
  - **Convênio que paga menos que o custo** (P4).
  - **Saída:** uma lista "foque aqui" com 3 a 5 ações sugeridas pela IA a partir dos números, que a gestão aceita ou descarta.
- **V2. Análise de mercado para precificação.**
  - **Concorrência por especialidade e bairro:** dados abertos do CNES/DataSUS (estabelecimentos e profissionais por município e especialidade).
  - **Público:** população e renda pelo IBGE (censo e PNAD) na área da clínica.
  - **Preços de referência:**
    - tabela que os convênios pagam (guias do ERP);
    - CBHPM como teto de referência;
    - preços que a própria clínica pesquisa e registra (concorrente, data, fonte). Sem raspagem de sites.
  - **Saída:** posição do preço da clínica na faixa do mercado, junto do piso de custo (§5.3). A pergunta é "estou abaixo do custo, na faixa ou acima, e quanto dá para subir".

### Fora deste plano

Boleto e Pix com baixa automática, Open Finance e remessa CNAB entram por parceiro, quando a migração do Nibo pedir.

**Ordem recomendada:** S0 → M0 → P1 a P3. A precificação não depende do livro-razão: usa a DRE e a ponte que já funcionam, e entrega valor para as clínicas agora, enquanto a fase BPO espera os insumos do Nibo.

---

## 8. Riscos

| Risco | Cuidado |
|---|---|
| Copiar código AGPL sem perceber | Regra da §2.1; revisão de PR procura trechos colados; nenhum repositório AGPL clonado dentro do projeto |
| Aprovar pagamento pelo celular de outra pessoa | aprovação só no portal logado; verificação em duas etapas acima da alçada (§4.3) |
| Preço errado por imposto desatualizado | regime por vigência, com campo "conferido pelo contador" obrigatório para publicar a tabela |
| Lançamento em dois sistemas (Nibo, ERP e Conecta) | uma fonte por entidade (plano §3.2), `UNIQUE (entidade_id, origem, origem_id)` |
| Pacote vendido abaixo do custo | preço mínimo com 100% de comparecimento; desconto máximo calculado |
| Dado financeiro de várias empresas num login só | papel por escritório, RLS, histórico de etapas e auditoria imutáveis |

---

## Fontes desta análise

Repositórios lidos em 30/11/2026 em pasta temporária, sem executar nenhum script, apagados ao final: `ribato22/BillKu` (`prisma/schema.prisma`), `ilab4/gestao-financeira` (migrations), `GravetoGeek/smarteconomy`, `GZimbra/PriceOps` (`assets/js/script.js`), `junioweb/precificacao` (`README.md`, `swagger.yaml`), `r69shabh/pricing-calculator` (`models.py`, `routes/tool_routes.py`), `PricingFrontier/haute` (`README.md`). Bigcapital, InvoiceShelf e Meteroid foram consultados pela API do GitHub (lista de módulos e tipos), sem clonar. Licenças conferidas no arquivo `LICENSE` de cada um. Nibo: [docs/analise-nibo-funcionalidades.md](docs/analise-nibo-funcionalidades.md) (28/11) e os prints pedidos na §2.2.
