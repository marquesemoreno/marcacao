# Auditoria de open-source em saúde: o que serve ao Conecta Saúde

**Data:** 30/11/2026
**Escopo:** medplum, hcw-home, Prescripto, ClinicFlow, open-helpdesk e a curadoria kakoni/awesome-healthcare
> **Atualização (30/11/2026, mesmo dia):** a partir da seleção do awesome-healthcare já foram feitos: Qualidade da IA em `/clinic/ia` (`dbb1c59`, ideia do seismometer), ficha prévia com condição e pontuação (`661ea2c`, ideia do Beda/Questionnaire) e rascunho da consulta/escriba (`34faa4e`, ideia do OpenScribe; desligado por padrão, pelo `ai-gateway`). Os demais itens do plano abaixo continuam em aberto.

**Método:** clone raso em pasta isolada (scratchpad da sessão, fora do repositório), leitura de README, licenças, modelos de dados e módulos centrais, e comparação com o que o Conecta Saúde **já tem** (schema Prisma com 81 modelos, `src/lib/*`, `vercel.json`). Nenhum código de terceiros foi copiado para o repositório.

## 0. O que aconteceu na coleta

| Alvo | Resultado |
|---|---|
| medplum/medplum | O `git clone --depth 1` **falhou** (`fatal: fetch-pack: invalid index-pack output`; o repositório é muito grande). Refeito com clone parcial + *sparse checkout*: READMEs, `package.json` de todos os pacotes, `server/src/workers`, `server/src/fhir/accesspolicy.ts`. Não li o código de UI nem de bots linha a linha. |
| hcw-home | É uma **organização**, não um repositório. Listei os 12 repositórios pela API do GitHub e clonei `hcw` (V6, ativo), `hcw-v5` e `backend` (V5, **arquivado**). Os frontends não foram clonados. |
| ARQUM21/Prescripto | OK. |
| Foridul35962/ClinicFlow | OK. |
| open-helpdesk/open-helpdesk | OK. |
| kakoni/awesome-healthcare | OK (313 linhas, 25 categorias). Conferi as licenças de 25 projetos pela API do GitHub. |

`gh` não está autenticado nesta máquina, então usei a API pública sem login.

### Ponto de partida: o que o Conecta Saúde já resolve

Antes de recomendar qualquer coisa, conferi no código para não sugerir o que já existe:

- **Fila e recepção:** `QueueTicket` com `@@unique([clinicId, day, series, number])` e nova tentativa em P2002 (`queue-ticket-server.ts:83-106`), além de `queue-order`, `queue-return`, `team-queue`, painel de TV e QR de chegada.
- **SLA:** `sla-calculator.ts` com expediente da clínica (`business-hours.ts`, `holidays.ts`).
- **Janela da Meta:** `messaging-window.ts` (OPEN / HUMAN_AGENT / CLOSED).
- **Auditoria e LGPD:** `AuditLog`, `PatientAccessLog`, `DataDeletionRecord`, consentimento por canal, exportação do titular, cron `data-retention`, `ai-gateway.ts` (mascara PII antes da IA, com trava no CI).
- **Automação:** `TagAutomation`, `AutomationRule`, `ChatAutomation`, régua, Jev.
- **Infra:** Next.js + Prisma + Postgres (Supabase) na Vercel (`gru1`), cerca de 15 crons na Vercel, **sem Redis e sem worker de fila**, Sentry e alertas de saúde.

**Conclusão de partida:** em fila, SLA e LGPD básica, o Conecta Saúde **já está à frente** de ClinicFlow e Prescripto. O valor real está em três fontes: o **open-helpdesk** (operação de atendimento), o **medplum** (integração e agente local) e a **auditoria de segurança do hcw-home** (lições de falhas reais em multi-tenant de saúde).

---

## 1. Matriz comparativa

| Repositório | Licença | Stack | Pontos fortes de arquitetura | Pontos fracos / riscos | Veredito |
|---|---|---|---|---|---|
| **medplum** | Apache-2.0 (pacotes v5.2.18) | TypeScript, Node, Postgres, Redis/BullMQ, React; servidor com forte dependência de AWS (S3, Lambda, SES, Textract, Comprehend) | FHIR R4 nativo; `@medplum/fhirtypes` traz só tipos, sem custo em runtime; AccessPolicy por compartimento; *subscriptions* com backoff exponencial limitado e auto-desativação após falhas; **Medplum Agent** (agente local como serviço Windows, executável único do Node e instalador assinado); pacotes `hl7` e `ccda` independentes | Adotar o servidor implica trocar a camada de dados inteira (FHIR como banco); muito acoplado à AWS; curva de aprendizado alta | **Extrair módulo/conceito**: tipos FHIR como contrato e padrão de agente local e de entrega de eventos. **Não** adotar o servidor. |
| **hcw-home** (HCW@Home V5/V6) | GPL-3.0 | V5: Node/Sails + MongoDB (arquivado). V6: Python/Django + DRF, django-tenants (um *schema* por tenant), Channels, Celery/Redis, LiveKit, Angular/Ionic | Estados de participante derivados de fatos (convidado, confirmado, chegou); convite por link de uso único; provedores de SMS/WhatsApp plugáveis; FHIR R4 (Appointment, Encounter, MedicationRequest); ClamAV em anexos; **auditoria de segurança pública** (`audit-securite.md`, 18/09/2026: 5 críticos e 27 graves) | Copyleft GPL; stack Python diferente do nosso; a própria auditoria declara que **não está pronto para produção com dados de saúde** sem as correções P0 | **Usar como referência**, principalmente a auditoria como lista de armadilhas. |
| **Prescripto** | **Sem arquivo LICENSE** (o selo "MIT" do README não vale juridicamente: todos os direitos reservados) | React 19, Express 5, MongoDB, Cloudinary | Separação em três portais (paciente, médico, admin); histórico de edição da prescrição (`editHistory`) | Horários ocupados ficam num objeto dentro do documento do médico, com ler-modificar-gravar sem transação (corrida: duas marcações no mesmo horário); cópia integral de `userData`/`docData` dentro de cada agendamento (desnormalização com PII duplicada); sem testes | **Descartar** como código. O conceito de "histórico de edição por campo" já é coberto pelo `AuditLog`. |
| **ClinicFlow** | MIT (`LICENCE`; o `package.json` diz ISC, inconsistente) | Express 5, MongoDB, Redis (cache), Socket.IO, Next.js | Modelo de fila simples: `WAITING/CALLED/COMPLETED/NO_SHOW`, prioridade 1/2/3 (normal/prioridade/emergência), check-in por QR com hash | Senha da fila calculada como máximo+1 **sem trava** (corrida); salas do Socket.IO (`joinUser`, `joinQueue`) entram **sem autorização** (qualquer cliente escuta eventos de outro paciente); sem testes; README com trechos "placeholder" | **Descartar**. O Conecta já resolve a mesma fila com unicidade + nova tentativa. |
| **open-helpdesk** | **AGPL-3.0** no núcleo; `ee/` (SSO, auditoria avançada, IA) com **licença comercial** | TypeScript, pnpm/turbo, Postgres + Drizzle, BullMQ, Vitest, Playwright | Motor de regras com contrato tipado (condições/ações em JSON) e **teste em ticket existente sem alterar nada**; SLA por prioridade em minutos úteis, com aviso e estouro **marcados uma única vez**; **RLS no Postgres** por `set_config('app.tenant_id')`; webhooks assinados (HMAC-SHA256 do corpo); paginação por cursor; MCP que passa pela API (herda escopo, limite e isolamento); IA que por padrão gera **nota interna**, não mensagem; importador que **não dispara regras**; pacote WhatsApp com janela de 24 h bem documentada | Copyleft de rede (AGPL): copiar trechos para um SaaS comercial obriga a abrir o código combinado; ainda em *alpha*; o que é mais interessante para auditoria e IA está no `ee/` comercial | **Adotar padrão** (reimplementação limpa, sem copiar código). É a fonte mais aproveitável. |
| **awesome-healthcare** | CC0-1.0 (a lista); cada projeto tem a sua | Índice | Boa cobertura de FHIR/HL7, motores de integração, NLP clínico e IA | Viés EUA/Europa (NHS, claims americanos); a maioria é EHR completo, fora do nosso escopo | **Usar como referência** (seleção na seção 3). |

---

## 2. Análise por domínio

### 2.1 Atendimento, triagem e filas/recepção

**O que o Conecta já tem e não precisa trocar:** estados da fila, prioridade, chamada na TV, volta à fila, SLA com expediente, atribuição por equipe.

**O que vale trazer (do open-helpdesk, em reimplementação própria):**

1. **Testar a automação numa conversa real antes de ligar.** O editor de regras do open-helpdesk tem "Test on an existing ticket": simula condições e ações contra dados reais sem gravar nada. Para o Conecta, isso tem valor direto: os dois números foram **bloqueados pela Meta em outubro por volume**, e automação por tag e régua disparam mensagens. Um botão "Simular" que mostra *quem receberia, o quê e quando* reduz esse risco sem tocar no envio.
2. **Aviso e estouro de SLA gravados uma vez só.** O open-helpdesk usa `sla_warned_at` e `sla_breached_at`; a varredura só age se a coluna estiver nula. É o jeito certo de evitar alerta repetido a cada execução de cron. Vale conferir se os avisos de "sem resposta" e "volta à fila" do Conecta já são idempotentes nesse sentido.
3. **Contrato único de condições e ações.** Hoje existem `TagAutomation`, `AutomationRule` e `ChatAutomation`. O open-helpdesk define um tipo `Condition { field, operator, value }` e uma união `RuleAction` guardados em `jsonb`, avaliados por uma única função pura. Unificar não é urgente. Mas, ao criar o **próximo** tipo de automação, ele deveria nascer nesse contrato, e não como um quarto motor.
4. **Importação não aciona regras.** O importador do open-helpdesk grava direto e **não** roda regras nem SLA ("trinta mil tickets fechados mandariam trinta mil e-mails"). Isso se aplica às pontes e importações de contatos: o dado histórico vindo do ERP não pode disparar régua, tag "sem resposta" nem reengajamento. Precisa de uma origem explícita (`source: "import" | "bridge-backfill"`) checada pelos motores.

**Do ClinicFlow e do Prescripto:** só lições de anti-padrão, já evitadas no Conecta: número sequencial sem unicidade, sala de tempo real sem autorização e horário ocupado guardado como objeto mutável.

**Transferência para humano:** o padrão do open-helpdesk ("a IA rascunha, a resposta padrão é nota interna, enviar ao cliente tem que ser a frase que o atendente digitou") confirma a linha já adotada no Jev (só age com confiança ≥ 0,85 e, abaixo disso, passa para a recepção) e na trava clínica. Nada a mudar, só manter.

### 2.2 Teleconsulta, engajamento e jornada do paciente

**hcw-home: estados derivados de fatos, não de um campo `status` editável.** O `Participant.status` do HCW é calculado: inativo vira cancelado; se tem `arrived_at`, chegou (*"ter aparecido vale mais que ter confirmado"*); depois vem confirmado ou indisponível, e por fim convidado ou rascunho. Na jornada do Conecta (lembrete D-1 → confirmação → QR de chegada → chamada → atendimento), derivar o estado a partir de carimbos de tempo (`confirmedAt`, `arrivedAt`, `calledAt`, `completedAt`) evita estado inconsistente (ex.: "não confirmou", mas fez check-in). Use como regra de leitura nos relatórios; não exige migração.

**Convite por link de uso único:** o HCW gera `access_url` com `one_time_auth_token` só para quem não tem e-mail nem telefone. O Conecta já tem `PatientToken` (`/p/[token]`). Lição da auditoria do HCW: esses tokens apareciam **na exportação CSV do admin** (C-04). Vale conferir se a exportação LGPD do titular e os relatórios em CSV do Conecta excluem tokens, hashes e segredos.

**Teleconsulta: não construir agora.** O HCW mostra o tamanho real do problema: LiveKit, gravação em S3, transcrição, ClamAV e, na auditoria, um LiveKit rodando com chaves `devkey/secret` expostas (C-03). Se surgir demanda, integrar um serviço pronto por link (LiveKit Cloud, Apache-2.0 no servidor, ou parceiro) e registrar no Conecta só o evento "teleconsulta agendada/realizada". Lembrar das exigências do CFM para telemedicina (Res. 2.314/2022: consentimento, registro em prontuário, identificação do médico).

**Prescripto:** os portais separados por papel já existem no Conecta (recepção, gestão, médico, TV, paciente). Nada a extrair.

### 2.3 Modelagem de dados, interoperabilidade e integrações

O ponto mais estratégico. Hoje cada ERP (Firebird Santa Clara, Urolaser, Onix) tem uma ponte `CLIENTES/<CLINICA>/index.js` sob pm2 e um formato próprio. O histórico de memória mostra uma dor recorrente: *"as duas pontes precisam do index.js novo"*, *"conferir duplicatas no pm2 list"*.

**1. Contrato canônico com formato FHIR R4 (sem servidor FHIR).**
Usar `@medplum/fhirtypes` (Apache-2.0, só tipos TypeScript) ou um subconjunto escrito à mão como **contrato entre ponte e nuvem**: `Patient`, `Practitioner`, `Schedule`/`Slot`, `Appointment` e, depois, `Encounter`. Cada ponte vira um adaptador "ERP → contrato". O Conecta continua com Prisma e as tabelas atuais; o mapeamento fica na borda.

Mapa de status sugerido (o `AppointmentStatus` atual é `PENDING/CONFIRMED/COMPLETED/CANCELLED/NO_SHOW`):

| Conecta | FHIR `Appointment.status` | FHIR `participant.status` (paciente) |
|---|---|---|
| PENDING | `booked` | `needs-action` |
| CONFIRMED | `booked` | `accepted` |
| (check-in pelo QR) | `arrived` / `checked-in` | `accepted` |
| COMPLETED | `fulfilled` | — |
| CANCELLED | `cancelled` | `declined` (se foi o paciente) |
| NO_SHOW | `noshow` | — |

Ganho: o próximo ERP custa um adaptador, não uma ponte nova; e, se a RNDS ou uma operadora pedir FHIR no futuro, metade do trabalho já está feita. **Não** é para expor um servidor FHIR agora.

**2. Ponte como agente instalável (padrão Medplum Agent).**
O Medplum Agent roda no local como **serviço do Windows** (Shawl), empacotado como **executável único do Node** (Node SEA), instalador NSIS **assinado**, com conexão de saída para a nuvem. Aplicado às pontes do Conecta:
- um executável versionado no lugar de `index.js` + pm2 editado à mão;
- a ponte informa versão e último sucesso no health check (os alertas de 15 min já existem; basta incluir a versão);
- conexão **de saída** (a ponte busca trabalho ou abre WebSocket). Se hoje `HospitalIntegration.apiUrl` aponta para uma URL de entrada no PC da clínica, isso elimina uma porta exposta;
- atualização por download assinado, sem acesso remoto ao PC.

**3. Entrega de eventos para terceiros (quando sair a API pública v1).**
Juntar os dois melhores padrões vistos:
- **assinatura** HMAC-SHA256 dos bytes exatos do corpo, num cabeçalho (open-helpdesk `webhooks/dispatch.ts`);
- **novas tentativas** com backoff exponencial limitado e *jitter* (medplum: limite de 8 h, cerca de 19 tentativas em aproximadamente 72 h) e **auto-desativação** do endpoint após N falhas seguidas (`subscription-failure-tracker.ts`);
- **eventos enxutos**: mandar `{ event, clinicId, appointmentId }` e deixar o receptor buscar o recurso com a chave dele, em vez de empurrar dados do paciente no webhook (minimização da LGPD).

**4. HL7 v2 e C-CDA:** só se aparecer laboratório ou hospital que fale HL7 v2. Nesse caso, `@medplum/hl7` (Apache-2.0, TS, depende só de `@medplum/core` e `iconv-lite`) resolve a leitura sem trazer o servidor.

### 2.4 IA, automação, BI e operação

- **MCP e ferramentas de IA passando pela mesma autorização da API** (open-helpdesk): o servidor MCP chama a API REST, nunca o banco, e herda escopo, limite e isolamento. O Copiloto da Recepção usa *tool calling*; a regra a manter é que **toda ferramenta da IA chame a mesma função de servidor que a tela chama, com o mesmo `clinicId` da sessão**, nunca uma consulta própria.
- **Segunda camada de desidentificação:** o `ai-gateway.ts` mascara PII por regra. O **OpenMed** (Apache-2.0, Python, NER clínico local e desidentificação de PHI) pode virar uma segunda passada num serviço à parte. Exige validar a qualidade em português antes. Fase 3.
- **Avaliação contínua do classificador:** o **seismometer** (Epic, BSD-3) é um framework para avaliar modelos de IA em saúde (calibração, desempenho por subgrupo). Não precisa adotá-lo; basta copiar a ideia: um relatório mensal do Jev com acerto por clínica, faixa de confiança e intenção, usando `AiInteractionLog`/`MessageTriage`, que já existem.
- **Métricas operacionais do open-helpdesk:** mediana (não média) de primeira resposta e de resolução, % dentro do SLA e mapa de calor hora × dia da semana. O Relatório já tem TTR e FRT e pico. Vale conferir se usa **mediana**: o caso das "118 h" de conversas esquecidas mostra o quanto a média distorce.
- **Fila de jobs:** o open-helpdesk e o medplum usam BullMQ/Redis. Para o Conecta, **não** trazer Redis só por isso. Se os crons de minuto começarem a se sobrepor, a evolução natural dentro do stack é uma fila sobre Postgres (ex.: `pg-boss`, MIT).

---

## 3. Seleção curada do awesome-healthcare

Filtrei os mais de 200 itens para os que resolvem um problema real do Conecta. EHRs completos (OpenEMR, OpenMRS, GNU Health etc.), imagem/DICOM, bioinformática e dispositivos ficaram de fora.

| Projeto | O que faz | Problema do Conecta que resolve | Licença (conferida) / cuidados |
|---|---|---|---|
| **Medplum** (`fhirtypes`, `hl7`, Agent) | Tipos FHIR, parser HL7 v2, agente local | Contrato canônico das pontes; agente instalável | Apache-2.0: usar como dependência; manter o NOTICE |
| **FHIR Converter** (Microsoft) | Converte HL7 v2/C-CDA/JSON para FHIR com templates Liquid | Converter ERP legado para o contrato canônico sem código | MIT. Motor em .NET: rodaria como serviço à parte, então só se houver muitos ERPs |
| **Open Integration Engine** | Fork comunitário do Mirth Connect (motor de integração) | Se as integrações passarem de ~5 ERPs ou laboratórios | MPL-2.0 (copyleft só por arquivo). Java, pesado. O **Mirth/NextGen Connect** aparece como NOASSERTION: as versões recentes deixaram de ser open-source, confirmar antes |
| **OpenHIM** | Mediador de informação em saúde (roteamento, auditoria de transações) | Referência de "barramento" com trilha de auditoria por mensagem | MPL-2.0, JS. Usar como referência |
| **HAPI FHIR JPA Starter** | Servidor FHIR pronto | Só se um contrato (RNDS/operadora) exigir uma fachada FHIR | Apache-2.0, Java: serviço separado, nunca dentro do app |
| **Inferno** | Testes de conformidade FHIR | Validar a fachada FHIR, se um dia existir | Apache-2.0, Ruby |
| **SUSHI / FSH** | Compila perfis FHIR | Documentar o contrato canônico como perfis | Apache-2.0, TS |
| **redox-hl7-v2** | HL7 v2 → JSON tipado | Alternativa leve ao `@medplum/hl7` | Apache-2.0, **sem commit desde 08/2025**: preferir o medplum |
| **fhir-kit-client** | Cliente FHIR para Node | Consumir um FHIR externo (operadora ou hospital parceiro) | MIT, TS, ativo |
| **OpenMed** | NER clínico local + desidentificação de PHI | Segunda camada do `ai-gateway` | Apache-2.0, Python. Validar em pt-BR |
| **seismometer** | Avaliação de modelos de IA em saúde | Relatório de qualidade do Jev e da triagem | BSD-3. Usar como conceito |
| **OpenScribe / Phlox** | Escriba médico local (áudio → nota) | Só se o módulo de prontuário (roadmap do odonto/ERP) chegar | MIT. Áudio de consulta é dado sensível: consentimento + trava clínica |
| **Synthea** | Gerador de pacientes sintéticos | Massa de teste sem dado real | Apache-2.0, Java. Gera nomes e convênios dos EUA; o seed da clínica demo já cobre melhor o nosso caso |
| **Beda EMR** | EMR nativo em FHIR (TS) | Referência de UI e modelagem de formulários FHIR (Questionnaire) para as fichas | MIT, TS, ativo |
| **Health Icons** | Ícones de saúde pública | Ícones de especialidade e procedimento no painel | Aparece como NOASSERTION na API: **conferir a licença** antes de usar |
| **Metriport** | API universal de dados de saúde | Referência de arquitetura de agregação | NOASSERTION na API (o projeto se apresenta como AGPL): **não** incorporar código |
| **Tuva** | Modelo de dados e *data marts* de claims | Referência para BI de faturamento/convênio | Apache-2.0, mas centrado em claims dos EUA. No Brasil, o equivalente é o **TISS** (ANS) |

Não entraram: Snowstorm/Hermes (SNOMED; o Conecta não codifica diagnóstico), openEHR/EHRBase (outro paradigma de modelagem), OMOP/OHDSI (pesquisa), DentalPin (o repositório mudou de endereço e não consegui verificar a licença; reavaliar quando o módulo odonto começar).

---

## 4. Plano em fases

### Fase 1: ganhos rápidos, baixo risco (1 a 3 dias cada, sem migração pesada)

> **Andamento (30/11/2026):**
> - 1.1: trava no CI `src/actions/server-actions-auth.guard.test.ts` (`abcf0dd`). Nenhuma brecha encontrada.
> - 1.2: exportação do titular tira links pessoais ativos (`4d03554`). O CSV do Relatório só tem números.
> - 1.3: conferido (só troca de texto). Trava `src/lib/no-code-eval.guard.test.ts` (`5f2d0b9`).
> - 1.4: `src/lib/file-content.ts` (`047c43a`). Recusa os envios da equipe; o que chega do paciente vira download se for HTML/SVG/programa.
> - 1.5: já coberto. A importação de contatos e marcadores não cria conversa, e o histórico do WhatsApp (`messages.set`) só vai para o log. Ponto aberto: uma mensagem que chega com horas de atraso (a instância caiu e despejou a fila) ainda dispara a IA e as boas-vindas.
> - 1.6: já era mediana (`report-metrics.ts`).

| # | Ação | Origem | Por que agora |
|---|---|---|---|
| 1.1 | **Teste de regressão "sessão da clínica A chamando dado da clínica B"** nas server actions e rotas de API mais sensíveis (ficha, conversa, anexo, exportação), com trava no CI como a do `ai-gateway` | hcw C-01 (JWT de um tenant aceito em outro em 7 rotas) | Defesa mais barata contra o pior incidente possível; a auditoria de 16–17/11 corrigiu pontos, e isso impede que voltem |
| 1.2 | **Conferir exportações** (LGPD do titular, CSVs do Relatório e do CRM): sem tokens de `PatientToken`, hashes, segredos nem campos de outra clínica | hcw C-04 | Revisão de 1 hora |
| 1.3 | **Conferir que as variáveis de modelos e respostas rápidas são só substituição de texto** (nada de motor de template que execute expressão) | hcw E-11 (Jinja sem sandbox = execução de código por qualquer editor de template) | Revisão de 1 hora |
| 1.4 | **Validar anexos pelo conteúdo real do arquivo** (bytes mágicos, ex.: `file-type`, MIT) além da extensão, nos uploads do paciente e de Disparos | hcw (ClamAV + file-type) | ClamAV não roda na Vercel; a validação por conteúdo roda |
| 1.5 | **Origem "import/backfill" que os motores ignoram** (régua, automação por tag, "sem resposta", reengajamento) | open-helpdesk (importador) | Evita disparo em massa acidental vindo das pontes. Risco ligado ao bloqueio da Meta |
| 1.6 | **Mediana em vez de média** em FRT e TTR no Relatório (se ainda for média) | open-helpdesk (reports) | Casos extremos (as 118 h) param de distorcer o indicador |

### Fase 2: evolução de arquitetura e fluxos (semanas)

| # | Ação | Origem |
|---|---|---|
| 2.1 | **Botão "Simular" nas automações**: mostra quem receberia, qual mensagem e quando, sem gravar nem enviar | open-helpdesk (dry-run) |
| 2.2 | **Contrato canônico com formato FHIR** entre pontes e nuvem + tabela de status (seção 2.3) + adaptadores por ERP | medplum `fhirtypes` |
| 2.3 | **Ponte como agente**: executável único do Node, serviço Windows, conexão de saída, versão no health check, atualização assinada | Medplum Agent |
| 2.4 | **Estado da jornada derivado de carimbos de tempo** nos relatórios (chegou > confirmou > convidado) | hcw `Participant.status` |
| 2.5 | **Contrato único de condições e ações** para automações novas (sem reescrever as atuais) | open-helpdesk `rules/types.ts` |
| 2.6 | **Entrega de webhooks** (HMAC, backoff com jitter, auto-desativação, eventos enxutos), **só junto com a API pública v1** | open-helpdesk + medplum |

### Fase 3: escala, interoperabilidade e governança (quando houver gatilho)

| # | Ação | Gatilho para começar |
|---|---|---|
| 3.1 | **RLS de verdade no Postgres** (`set_config('app.tenant_id')` por transação + política por tabela), como defesa em profundidade além do filtro por `clinicId` | Mais de ~20 clínicas, ou um contrato/auditoria que exija. Com Prisma, isso pede *extension* com `$transaction` em toda consulta e cuidado com o *pooler* |
| 3.2 | **Fachada FHIR somente leitura** (HAPI ou Medplum como serviço separado) | Pedido concreto de RNDS, operadora ou hospital parceiro |
| 3.3 | **Teleconsulta** por integração (LiveKit Cloud ou parceiro), registrando só o evento | Clínica pagante pedindo |
| 3.4 | **Motor de integração** (Open Integration Engine) ou FHIR Converter | Mais de ~5 ERPs ou laboratório HL7 v2 |
| 3.5 | **Segunda camada de desidentificação** (OpenMed) | Novos usos de IA sobre texto livre clínico (escriba, resumo de prontuário) |
| 3.6 | **Trilha de auditoria à prova de adulteração** (append-only + encadeamento por hash no `AuditLog`) | Exigência de certificação ou contrato hospitalar |

### Não fazer agora (critérios contra over-engineering)

- **Não adotar o Medplum como backend/CDR.** Trocaria o Prisma e as 81 tabelas por FHIR como banco, com muita dependência de AWS, sem cliente pedindo FHIR.
- **Não subir servidor FHIR próprio** enquanto ninguém consumir FHIR.
- **Não trazer Redis/BullMQ** por imitação. Enquanto os crons da Vercel aguentarem, o custo operacional não se paga; o próximo passo, se preciso, é uma fila sobre Postgres.
- **Não fazer fork** do open-helpdesk (AGPL) nem do hcw (GPL).
- **Não construir WebRTC/teleconsulta própria.**
- **Não adotar terminologias** (SNOMED, servidores de terminologia) nem openEHR: não há codificação clínica no escopo atual.
- **Não unificar os três motores de automação de uma vez.** Só o próximo nasce no contrato novo.

Regra geral: cada item da fase 2 ou 3 só começa com **um gatilho concreto** (cliente, contrato, incidente ou dor medida), não porque "um projeto famoso faz".

---

## 5. Riscos

### 5.1 Licenças open-source em SaaS comercial

| Licença | Onde aparece | O que significa para o Conecta |
|---|---|---|
| **AGPL-3.0** | open-helpdesk (núcleo), Metriport (provável) | Uso por rede conta como distribuição: copiar trechos para o Conecta obrigaria a oferecer o código-fonte de toda a obra combinada às clínicas. **Ler para entender o conceito pode; copiar código, não.** Reimplementar do zero, a partir da ideia. |
| **Licença comercial** | open-helpdesk `ee/` (SSO, auditoria avançada, IA) | Nem para consulta detalhada: as ideias de IA e auditoria do Conecta já existem, e é melhor não se contaminar. |
| **GPL-3.0** | hcw-home | No SaaS puro, a GPL não dispara por uso em rede. **Mas as pontes são instaladas no PC da clínica: isso é distribuição.** Se uma ponte incorporar código GPL, o código da ponte precisa ser entregue à clínica. Mantenha as pontes livres de código GPL. |
| **Sem LICENSE** | Prescripto | Todos os direitos reservados, apesar do selo "MIT" no README. Não usar nada. |
| **MPL-2.0** | Open Integration Engine, OpenHIM | Copyleft só nos arquivos modificados. Rodar como serviço separado é tranquilo. |
| **Apache-2.0 / MIT / BSD** | medplum, FHIR Converter, OpenMed, seismometer, fhir-kit-client | Livres para uso comercial. Apache exige manter LICENSE e NOTICE e dá concessão de patente. |
| **NOASSERTION** | Mirth/NextGen Connect, Health Icons, Ottehr, Metriport | A API do GitHub não identificou a licença: **ler o arquivo antes** de qualquer uso. |

### 5.2 Isolamento multi-tenant

- A auditoria do HCW mostra a falha clássica: **uma rota que "esquece" o guarda de tenant** (7 rotas usando a classe de autenticação crua em vez da que confere o tenant). No Conecta, o equivalente é uma server action ou rota que lê `clinicId` do corpo da requisição em vez da sessão, ou que faz `findUnique({ id })` sem `clinicId`. O item 1.1 da Fase 1 ataca isso.
- Tempo real: o ClinicFlow deixa qualquer socket entrar na sala de outro paciente. No Conecta, o link da TV (`/tv/<token>`) e o `/p/[token]` são acessos sem login por token. Mantenha os tokens longos e aleatórios, com escopo de uma clínica e revogáveis, e **sem dado clínico** na TV (só nome curto/senha e sala).
- RLS hoje: as tabelas `conversations`, `messages` e `contacts` têm `ENABLE ROW LEVEL SECURITY` (bloqueia o acesso anônimo pela API do Supabase), mas o isolamento real está no código. A Fase 3.1 é a defesa em profundidade.

### 5.3 Trilha de auditoria

- `AuditLog` (`action`, `entity`, `changes`) e `PatientAccessLog` já cobrem "quem viu e quem mudou". Falta garantir: (a) que o app **nunca atualiza nem apaga** linhas de auditoria (só insere); (b) que o `changes` não guarda o dado sensível em claro além do necessário (ex.: guardar "campo X alterado", não o diagnóstico antigo e o novo); (c) retenção definida pelo cron `data-retention`.
- O open-helpdesk põe a "auditoria avançada" no `ee/` comercial: sinal de que é um diferencial vendável para clínicas maiores.

### 5.4 Minimização de dados sensíveis (LGPD art. 11, sigilo médico)

- **Desnormalização com PII** (Prescripto copia o paciente inteiro em cada agendamento): evitar. No Conecta, cuidado com snapshots em `BroadcastRecipient`, logs de webhook (`WebhookLog`) e `AiInteractionLog`. Guarde IDs e o mínimo, e expire.
- **Webhooks e eventos para terceiros:** eventos enxutos (só IDs) + busca autenticada.
- **IA:** manter o `ai-gateway` como único caminho. Qualquer biblioteca nova de IA (escriba, NER) entra **atrás** dele, com a mesma trava no CI.
- **Áudio e vídeo de consulta** (se teleconsulta ou escriba chegarem): gravação só com consentimento explícito, armazenamento cifrado e retenção curta. A auditoria do HCW achou `recording_url` editável lendo qualquer objeto do S3 (E-07): nunca aceite caminho de arquivo vindo do cliente.

### 5.5 Operacionais

- **Pontes em PC de clínica** são o ponto mais frágil (deploy manual, pm2 duplicado, versões divergentes): a Fase 2.3 ataca isso.
- **Bloqueio da Meta por volume:** qualquer automação nova (inclusive das ideias deste relatório) passa pelo ritmo de envio compartilhado e pela simulação (2.1).
- **Dependência de projeto em *alpha*:** o open-helpdesk muda API e schema. Por isso, só conceitos, nunca dependência.

---

*Relatório produzido a partir de leitura estática dos repositórios em 30/11/2026. Nenhum serviço de terceiros foi executado e nenhum código foi copiado para o Conecta Saúde.*
