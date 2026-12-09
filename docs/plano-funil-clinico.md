# Plano — Funil clínico (indicação → realização)

09/12/2026 · status: **entregue** (fatias 1–4: 7c810db, af32f2d, c3d3d8e, d338e9e; RLS 604b476) · preenche a etapa 4 do Caminho do dinheiro (`docs/plano-tela-funil.md`)

## Problema

Hoje não sabemos quantos pacientes saem da consulta com pedido de exame, procedimento ou cirurgia, nem quantos voltam para fazer. Não existe fonte pronta:
- o escriba não guarda o conteúdo da consulta;
- as tabelas de "pedidos" do sistema da clínica (PV1/PV2) são de estoque, não clínicas.

Por isso a indicação precisa ser **anotada uma vez**. A realização a gente **detecta sozinha** pela agenda.

## Como funciona

1. **Anotar a indicação, em 2 cliques.** Quando a recepção marca o paciente como **Atendido** na Agenda, aparece a pergunta opcional "Saiu com indicação?":
   - escolher Exame, Procedimento ou Cirurgia (pode mais de um);
   - descrição curta e valor estimado, os dois opcionais.

   O médico pode fazer o mesmo na tela "Meus pacientes".
2. **Realização automática.** Quando o mesmo paciente (mesmo telefone) aparece de novo na agenda, depois da indicação, num atendimento que não é consulta nem retorno, as indicações de exame e procedimento dele são dadas como **realizadas**. Cirurgia costuma ser fora da clínica: fecha à mão.
3. **Lista "Indicações em aberto"** (gestão e recepção):
   - paciente, o que foi indicado, há quantos dias, médico;
   - botões **Realizou**, **Não vai fazer** (com motivo, igual aos motivos de perda) e **Chamar no WhatsApp**, com mensagem pronta para revisar. Nada sai sozinho.
4. **Etapa 4 do Caminho do dinheiro:**
   - passos: consultas atendidas → com indicação → realizadas;
   - goteira: indicações em aberto há mais de 30 dias, em R$ quando houver valor informado, senão em quantidade;
   - o link leva para a lista.

## Regras de negócio

- **O que não foi informado não vira zero.** O ticket médio é de consulta e não serve para estimar cirurgia: sem valor informado, a goteira mostra só a quantidade. Meses antes da primeira indicação anotada continuam "ainda não medido".
- **Os prazos contam por data de Brasília.** Exame feito no mesmo dia, depois da consulta, conta como realizado.
- **Uma volta fecha todas as indicações abertas** de exame e procedimento daquele paciente. É uma simplificação: o sistema da clínica não diz qual pedido foi atendido. Se a recepção discordar, desfaz à mão.
- **Paciente sem telefone na agenda:** não fecha sozinho, só à mão.
- **Quem pode:**
  - anotar: recepção, gestão e médico;
  - ver a lista: gestão e recepção;
  - ver o valor: todos que veem a lista;
  - a etapa no Caminho do dinheiro: só gestão.
- **LGPD:** a descrição é dado de saúde. Ela fica só na clínica e segue as mesmas regras da ficha (registro de acesso, exclusão do titular e exportação do titular incluem a indicação).

## Casos de borda

- Indicação anotada por engano: dá para apagar no mesmo dia; depois disso, só "Não vai fazer".
- Paciente que muda de telefone: perde a ligação automática e fecha à mão.
- Isolamento: tudo por `clinicId` da sessão, sem exceção.
- A detecção roda na leitura (lista e relatório), sem cron. Na primeira versão, olha 120 dias para trás.

## Banco

Tabela nova `ClinicalIndication`, com migration. Não mexe em tabela quente.
- Campos: `clinicId`, `phone`, `patientName`, `bridgeNumero`/`appointmentId` de origem, `doctor`, `kind` (EXAME | PROCEDIMENTO | CIRURGIA), `description?`, `valueCentavos?`, `status` (ABERTA | REALIZADA | DESISTIU), `resolvedBy` (AUTO | MANUAL), `lossReason?`, `createdById`, datas.

## Arquivos

- `prisma/schema.prisma` + migration.
- `src/lib/clinical-indication.ts` + teste: casar indicação × agenda e contar a etapa 4. Função pura.
- `src/actions/clinical-indication.ts`: criar, fechar e listar, com permissões.
- `src/components/clinic/agenda/…`: a pergunta ao marcar Atendido.
- Tela do médico: o mesmo botão.
- `src/app/(clinic)/clinic/indicacoes/page.tsx`: a lista. Link no menu dentro de Agenda.
- `src/lib/money-funnel.ts` + `src/actions/money-funnel.ts`: a etapa 4.
- LGPD: exportação e exclusão do titular.

## Fatias

1. **Regra pura com TDD + migration:** casamento e contagem.
2. **Anotar:** a pergunta no Atendido da Agenda e o botão na tela do médico.
3. **Lista "Indicações em aberto"** com Realizou, Não vai fazer e WhatsApp.
4. **Etapa 4 no Caminho do dinheiro + LGPD + revisão + conferência na demo.**

## Fora desta entrega

- Lembrete automático para quem não fez: dá para ligar depois, via automação de Disparos.
- Valor puxado da tabela de preços.
- Indicação vinda do prontuário de outro sistema.
