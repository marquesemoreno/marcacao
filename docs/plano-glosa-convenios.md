# Plano — Glosa e atraso dos convênios

09/12/2026 · status: **aprovado** (mostrar o "pago a menos": sim) · preenche "Glosa dos convênios" na etapa Financeiro do Caminho do dinheiro (`docs/plano-tela-funil.md`)

## Problema

Hoje a etapa Financeiro mostra só "Faturado que não entrou no banco". Esse número mistura três coisas:

- o que o convênio **ainda vai pagar** dentro do prazo, que é normal;
- o que está **atrasado** além do prazo do contrato;
- o que o convênio **pagou a menos** (glosa), que provavelmente não volta.

Sem separar, o gestor não sabe se tem que cobrar, recorrer ou só esperar.

## O que já existe

| Fonte | O que tem | Limite |
|---|---|---|
| **Financeiro do Conecta** | Contas a receber com o contato do tipo **Convênio**, parcelas com vencimento e baixa; o cadastro do convênio já tem **prazo de recebimento (dias)** | Só para quem usa o módulo; o aging de hoje (`src/lib/fin/aging.ts`) não separa por convênio |
| **Ponte Santa Clara** (Firebird, banco FATURA) | `FECHAMENTO`: lote por convênio com `TOTAL`, `GLOSA`, `ARECEBER`, `RECEBIDO`, `NOTAFISCAL`; guias (`CPS1`/`INTER2`) com coluna de glosa | **A glosa está zerada desde julho/2026** (`docs/mapeamento-firebird-santa-clara.md`): a clínica não lança. Colunas de data do `FECHAMENTO` ainda não conferidas |
| **Ponte Urolaser** | Não lê faturamento de convênio | Fica fora desta entrega |

## Como funciona

1. **A receber de convênio, por idade.** Para cada convênio: valor dentro do prazo, vencido há 1–30, 31–60, 61–90 e mais de 90 dias.
   - "Vencido" conta a partir do **prazo do contrato** (cadastro do convênio), não de 30 dias fixos.
   - Convênio sem prazo cadastrado usa o vencimento da parcela.
2. **Glosa, em duas formas, sempre com o rótulo certo:**
   - **Glosa informada:** a clínica lançou o valor glosado.
   - **Pago a menos:** o lote foi quitado com menos do que foi apresentado. A diferença aparece como "pago a menos (provável glosa)", nunca como glosa confirmada.
   - Lote ainda não pago não entra em nenhuma das duas.
3. **Caminho do dinheiro, etapa Financeiro:**
   - goteira **"Convênio atrasado além do prazo"**, em R$, com link para a lista por convênio;
   - goteira **"Glosa / pago a menos no mês"**, em R$;
   - sem dado de convênio, as duas ficam em "ainda não medido", nunca zero.
4. **Tela por convênio** (Financeiro › Convênios, só gestão): uma linha por convênio com apresentado, recebido, glosa, pago a menos, a receber no prazo e atrasado, e a % de glosa. Clicar abre os títulos ou lotes.

## Regras de negócio

- **O que não foi informado não vira zero.** Glosa zerada no sistema da clínica com lotes quitados a menos = mostra o "pago a menos" e avisa que a glosa não é lançada.
- **Competência:** a glosa conta no mês em que ficou conhecida, sem reescrever mês fechado (regra do `PLANO_MODULO_FINANCEIRO.md`).
- **Quando há as duas fontes**, vale a do Financeiro do Conecta; a ponte só preenche a clínica que não usa o módulo.
- **Só gestão** vê. Nada é dado de paciente: é tudo agregado por convênio e lote.

## Achado (09/12)

Nenhuma clínica tem conta a receber de convênio no Financeiro do Conecta (produção: só 9 contas a pagar). O faturamento de convênio mora no sistema da clínica e vem pela ponte. A fatia 2 (fonte Conecta) ficou suspensa: mostraria "ainda não medido" para todas. A fonte real é a ponte (fatias 0 e 3).

## Fatia 0 — banco da Santa Clara conferido (10/12, backup de 09/12)

Tabela `FECHAMENTO` (banco FATURA), um lote por convênio:

| Coluna | Uso | Preenchida? |
|---|---|---|
| `TOTAL` | apresentado | sempre |
| `VENCIMENTO` | quando o convênio deveria pagar | ~99% |
| `RECEBIDO` | quanto pagou | ~80% dos lotes de 2023–2025 |
| `DATA3` | **data do recebimento** | 100% dos lotes pagos |
| `GLOSA` | glosa lançada no lote | ~25% dos lotes |
| `ARECEBER`, `DATA2`, `FINANCEIRO`, `PARCIAL` | — | vazias, não usar |

- **A glosa é lançada no lote** (a "glosa zerada desde julho" é nas guias `CPS1`/`INTER2`, não aqui). Em 96–99% dos lotes pagos, `TOTAL = RECEBIDO + GLOSA`; pago a menos além da glosa é raro (2–6 lotes por ano).
- **Prazo do contrato não está cadastrado** (`CONVENIO.LIMITERECEBFATURA` e `DIASGLOSA` vazios): o atraso conta do `VENCIMENTO` do lote.
- **Os convênios pagam em média 30 dias depois do `VENCIMENTO`** (2026: 60 dias). O "vencimento" do sistema é otimista.
- **Há um volume grande de lotes vencidos sem pagamento lançado**, inclusive de 2025 em alguns convênios. Parte é o atraso normal de 2–3 meses; os mais antigos **precisam ser confirmados com a clínica** (dívida real ou recebimento não baixado no lote). Valores e convênios ficam fora do repositório (público): nota privada no Obsidian.
- O `FECHAMENTO` não liga ao banco FINANCEIRO (`FINANCEIRO` vazio): não dá para cruzar com a baixa do contas a receber.

### Guia não enviada e atendimento sem guia (pedido de 10/12)

- **Guia → lote:** `CPS1.FATURA` = `FECHAMENTO.SEQUENCIA`. Guia de convênio (não particular), com valor e situação normal (`A_SITUACAO = 0`), **sem lote depois de N dias do atendimento** = provavelmente não enviada pela faturista. Todo mês há guias nessa condição; parte vira lote no mês seguinte, o resto fica esquecido.
- **Atendimento → guia:** `MARCACAO.CODIGOCPS` quase nunca é preenchido. Liga por paciente (`CODIGOPAC`) e data (−3 a +7 dias). Só dá para afirmar "atendeu e não tem guia" quando a chegada foi registrada (`HORAFATURA`, ou Chegou/Atendido na Agenda do Conecta). Na Santa Clara isso é raro hoje; a conferência vale mais para clínica que marca a chegada.
- Guias de valor zero e situações diferentes de 0 ficam de fora. **SUS** pode ser faturado por outro caminho (BPA): confirmar antes de contar.

**Consequência para o plano:** a fonte da ponte serve. A regra da fatia 1 usa `VENCIMENTO` (sem prazo de contrato), `RECEBIDO`, `GLOSA` e `DATA3` como `quitadoEm`.

## Fatias

0. ✅ **Conferir o banco da Santa Clara (restaurado localmente):** colunas de data do `FECHAMENTO` e se `RECEBIDO`/`ARECEBER` estão preenchidos. Se não estiverem, a fatia 3 sai do plano e eu aviso antes.
1. ✅ **Regra pura com TDD** (`src/lib/fin/convenios.ts`): idade por convênio com prazo do contrato; glosa informada × pago a menos; montagem das duas goteiras.
2. ⏸ **Fonte Financeiro do Conecta** (suspensa, ver Achado) + tela Financeiro › Convênios + goteiras no Caminho do dinheiro. Conferir na demo.
3. ✅ **Ponte Santa Clara (10/12):** `GET /api/faturamento/convenios?desde=AAAA-MM-DD` no `CLIENTES/SANTA CLARA/index.js`, só leitura e só números: `lotes` [lote, convênio, fechado em, vencimento, apresentado, recebido, glosa, recebido em], `guiasSemLote` [data, convênio, valor] e `chegouSemGuia` [data, convênio], mais o mapa de convênios. SQL testado no backup de 09/12 (~6 s cada consulta, rodam em paralelo). **Falta instalar no PC da clínica** (copiar o `index.js`, `pm2 restart`). Depois: o lado do Conecta (tela por convênio + goteiras) lendo esse endpoint.
4. ✅ **Lado do Conecta (10/12, 13f7568):** Financeiro › Convênios (atraso por faixa, glosa, pago a menos, guias sem lote há +45 dias, chegou sem guia) e 3 goteiras no Caminho do dinheiro (atraso +30 dias, guia não enviada, glosa do mês). Conferido na demo em produção. Com dado real só depois da ponte instalada.
   ✅ **10/12 008fc10:** lista guia a guia para a faturista (nº da guia / da marcação no sistema da clínica, sem nome de paciente) e aba Convênios no painel do BPO. A ponte manda esses números a partir desta versão do `index.js`.
   **Conferência de faturamento:** lista "Guias fora de lote" (por convênio, idade em dias desde o atendimento, valor) e "Atendeu e não tem guia" (só com chegada registrada). Goteira "Guia não enviada" no Caminho do dinheiro. Mesma ponte, endpoint só de leitura.
5. **Revisão + memória + Obsidian.**

## Fora desta entrega

- **Recurso de glosa** (prazo, status, recuperado): é o passo seguinte natural, com tabela própria.
- Glosa por guia e motivo TISS, e importação do XML de retorno do convênio.
- Urolaser: depende de mapear o faturamento no banco dela.
- Alerta no WhatsApp do gestor quando a glosa sobe.

## Perguntas antes de começar

1. ~~Mostrar o "pago a menos (provável glosa)"?~~ **Sim** (09/12).
2. A Santa Clara lança glosa em algum lugar fora do sistema (planilha, por exemplo)? Se sim, dá para importar depois.
