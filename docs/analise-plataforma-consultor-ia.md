# Análise da plataforma do consultor (Consultor-IA) — o que trazer para o Financeiro do Conecta

*02/12/2026. Leitura feita só como convidado, sem salvar nem rodar nada. Aqui só entram as funcionalidades; nenhum dado de cliente.*

## O que é

O Consultor-IA (consultoriaacademy.com.br) é um "ecossistema de gestão para MPE com IA". Cada cliente é um **projeto** e o consultor enxerga todos numa carteira. Tem módulos operacionais (BPO, Faturamento, Estoque), módulos de análise (DRE, Precificação, Balanço), cadastros, um "cérebro" (Conhecimento + Memória) que alimenta a IA, uma área de tarefas da equipe (Mission Control) e o controle de consumo da IA por projeto.

Ele é genérico, feito para comércio e serviços. O nosso é de clínica e já vem com o que a clínica tem de especial: agenda, ERP pela ponte, convênio, repasse e Nota Fiscal. Então a ideia é copiar a **lógica de consultor**, não as telas de varejo.

## Mapa das funcionalidades × o que já temos

| Área no Consultor-IA | O que faz | No Conecta hoje |
|---|---|---|
| **Lançamentos (BPO)** | Lançamento com Empresa/Pessoal, natureza, vencimento, competência, plano, centro (com rateio) e **baixa no mesmo formulário**; botão **Gerar recorrência**; tela "Recorrentes"; filtros por status, auditoria e banco; contadores (vencem hoje, a pagar, a receber) | Contas a pagar, Aprovar, baixa, rateio. **Falta recorrência**; a baixa é um passo à parte |
| **Importar** | Um botão só, que aceita qualquer arquivo (PDF, planilha, OFX, XML, Word, foto) ou **foto tirada na hora**, e a IA lê | Caixa de entrada (upload/WhatsApp + IA) e OFX na conciliação, em telas separadas |
| **Auditar lançamentos** | Lista de erros por tipo: **baixa faltando**, conta errada, grupo errado; assistente de correção; auditoria rápida (500 por vez) ou completa | **Não temos** |
| **Fluxo de caixa sintético** | Em formato de **margem de contribuição**: recebimento − gastos variáveis = margem − fixos = saldo operacional − não operacional = resultado; clica e abre os lançamentos | Fluxo realizado + a vencer, sem essa escada |
| **Cadastro de bancos** | Conta **"Banco a Identificar"** (conta de espera), Caixa interno/cofre, cartão de crédito, **transferência entre contas**, saldo pelas baixas | Contas bancárias e transferência. **Falta a conta de espera** |
| **DRE** | DRE sintético em margem de contribuição **e** a "visão contábil BR" (receita líquida, lucro bruto, EBITDA) lado a lado; lucratividade operacional e final; **itens obrigatórios ausentes** ("clique para lançar os faltantes"); arbitrados × lançados | DRE gerencial com margem de contribuição e comparação de meses |
| **DRE › Análise** | **Ponto de equilíbrio**, margem %, faturamento/lucro/custos **× meta** e tendência, curva ABC de gastos, gastos × **média do segmento**, variáveis × fixos, **"Palavra do Analista"** (parecer automático) | Comparação entre meses. Sem meta, sem ponto de equilíbrio, sem parecer |
| **DRE › Contas obrigatórias** | Cadastro de médias do cliente (vendas, CMV %, Simples %, folha, aluguel, água, luz, internet, contador, pró-labore). Serve para **arbitrar** o que falta e alertar quando uma conta do mês não veio | **Não temos** |
| **DRE › Auditoria entre módulos** | Cruza faturamento × entradas do BPO e CMV de vendas × estoque × BPO, mostrando a diferença | Não temos. Para nós o cruzamento seria **agenda/ERP × recebido** |
| **Precificação** | Ficha técnica (insumos), custo fixo e variável %, limite de lucratividade, "precificar com IA", **metas de resultado** (simula o impacto), política de preços, DRE por produto | Não temos |
| **Balanço patrimonial** | Manual, com IA ou automático; por centro de custo | Não temos |
| **Imobilizado** | Vida útil, depreciação mensal, valor residual e contábil; importa por Excel | Não temos |
| **Faturamento** | Vendas, orçamentos (funil e conversão), NF de saída e de entrada, automação, vendedor com comissão e meta | Agenda, Relatório e Notas. Repasse está na Fase 3 |
| **Estoque** | Entrada/saída/ajuste, curva ABC, giro, reposição, mapa de calor | Fora do escopo agora |
| **Conhecimento + Memória** | Base por cliente (decisões, processos, arquivos, URLs) indexada para a IA; memória com grafo | Copiloto existe, mas sem base por cliente |
| **Mission Control** | Tarefas da equipe com quadros, kanban, Gantt, calendário, RACI, "brain dump", **cofre de senhas/documentos**, drive | Não temos tarefas do BPO |
| **Consumo da IA** | Limite mensal por projeto; uso por membro, módulo e dia | Não temos medição por clínica |
| **Dashboard** | Filtros Empresa/Pessoal e centro; vencimentos hoje / 3 dias / 7 dias; vencidas; saldo; top 5 grupos | Início do Financeiro (parecido) |
| **Modo privacidade** | Um botão borra os valores na tela | Não temos |

## O que trazer, por prioridade

### 1. Fácil e com ganho rápido (cabe na Fase 2 que já está em andamento)
1. **Recorrência no lançamento**: "repetir todo mês até…", mais uma lista de recorrentes. A Fase 2 já previa isso e é o que mais tira trabalho do BPO.
2. **Baixa dentro do lançamento**: quando a conta já foi paga, registrar no mesmo formulário (data, valor, banco).
3. **Conta "Banco a identificar"**: um lugar para o dinheiro que entrou ou saiu sem dono, para a conciliação não travar. Ela aparece como pendência no fechamento.
4. **Auditoria de lançamentos**: lista de "baixa faltando", vencido sem baixa, conta em grupo errado, sem centro de custo, valor fora da média. É regra pura e testável (TDD), e encaixa no checklist de fechamento.
5. **Vencem hoje / em 3 dias / em 7 dias** no Início.
6. **Modo privacidade**: o BPO abre a tela na frente do cliente ou na reunião.

### 2. Médio, e é o que diferencia (análise do consultor)
7. **Contas obrigatórias por clínica**: aluguel, luz, água, internet, contador, folha, pró-labore e Simples com o valor médio. Daí vem o alerta "faltou lançar X este mês" e o DRE "arbitrado" para o mês ainda aberto.
8. **Metas e ponto de equilíbrio no DRE**: meta de faturamento, lucro e custo por mês; quanto precisa faturar para empatar; faturamento × meta.
9. **Duas leituras do DRE**: a gerencial (margem de contribuição) e a contábil (receita líquida → EBITDA), na mesma tela.
10. **Parecer automático ("Palavra do Analista")**: 3 a 5 frases sobre o mês. O nosso portão de IA (ai-gateway) já existe, e a trava clínica não se aplica aqui.
11. **Cruzamento entre módulos, versão clínica**: atendido na agenda/ERP × recebido no banco × nota emitida. Mostra quem atendeu e não pagou, e quem pagou sem nota. Esse é **mais forte que o dele**, porque só nós temos a agenda.
12. **Fluxo de caixa na escada da margem de contribuição**, com clique para abrir os lançamentos.

### 3. Maior, para depois
13. **Tarefas do BPO** (Mission Control enxuto): tarefas por clínica com responsável e prazo, ligadas ao fechamento. Sem Gantt nem RACI.
14. **Base de conhecimento por clínica** para o copiloto: decisões, processos, contratos.
15. **Consumo de IA por clínica**: limite e uso. Ajuda na franquia de IA do preço.
16. **Imobilizado com depreciação** e **balanço patrimonial simples**: só se a Sinergia for entregar balanço gerencial.
17. **Precificação de procedimento**: custo do procedimento (insumos + tempo de sala + repasse) × preço por convênio/particular. Combina com a Ocupação de salas que já temos.

### Não vale trazer
- **Empresa × Pessoal** misturados no mesmo caixa: para clínica isso confunde e esbarra em LGPD/contábil. Se precisar, o pró-labore já resolve.
- **Estoque, orçamentos de venda, mapa por estado, vendedores**: são de varejo, e as clínicas usam o ERP para isso.
- **Cofre de senhas** dentro do sistema: é risco de segurança e não é o nosso foco.

## Coisas de UX que vale copiar
- Um botão **Importar** só, que aceita qualquer arquivo ou foto.
- Um filtro de **competência** separado do filtro de **vencimento** em todas as listas.
- Contadores clicáveis no topo da lista (vencem hoje, a pagar, a receber).
- Tour de primeiro uso em cada módulo.
- A IA explica "por onde começar": a ordem de preenchimento dos módulos.
