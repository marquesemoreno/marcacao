# Vídeo 2 — Lembretes e confirmação automática (gravação)

Seed rodado em 29/11, às 19:46. "Amanhã" é segunda, 30/11. Login: recepção da Clínica Vida (demo).

## Falas para o VoiceStudio (um arquivo por cena)

Gere cada bloco num arquivo separado (`v2-c1.mp3`, `v2-c2.mp3` …). Assim, se uma cena ficar mais longa ou mais curta,
você só ajusta o corte no CapCut.

**v2-c1**
Falta é dinheiro perdido, e é um horário que outro paciente queria. Por isso, um dia antes, o Conecta Saúde manda o lembrete.

**v2-c2**
O lembrete vai pelo WhatsApp oficial, com o nome do paciente, o médico e o horário.

**v2-c3**
O paciente responde do jeito dele. "Confirmo", "tô indo", "ok"… o sistema entende e confirma na agenda.

**v2-c4**
Quando ele quer remarcar, ou a resposta não é clara, a conversa vai direto para a recepção, já sinalizada. A inteligência artificial só age sozinha quando tem certeza.

**v2-c5**
E quando o paciente avisa que o número está errado, o contato fica marcado, e a clínica corrige o cadastro.

**v2-c6**
Se alguém cancela, a vaga pode ser oferecida automaticamente para quem estava na lista de espera.

**v2-c7**
E no relatório, você vê quantos confirmaram, quantos cancelaram e quantos não responderam.


## Roteiro de cliques (gravar a tela sem falar)

Deixe cada tela parada uns 6 a 8 segundos. Sobra é melhor que falta: o corte é feito depois, pelo tamanho do áudio.

| Cena | O que fazer na tela |
|------|---------------------|
| c1 | **Agenda** → avançar para **amanhã (30/11)** → parar com o mouse sobre as consultas Pendentes |
| c2 | **Chat** → abrir **Fábio Azevedo** → passar o mouse devagar sobre o lembrete enviado (nome, data, médico, horário) |
| c3 | **Chat › Finalizadas** → abrir **Carolina Peixoto** ("Confirmo! Obrigada 😊" → "Consulta confirmada!") → voltar para a Agenda de amanhã e parar no horário das 08:00, Dra. Lívia Andrade, já **Confirmado** |
| c4 | **Chat** → **Fábio Azevedo** de novo → parar na etiqueta **⚠️ Remarcação Pendente** e na mensagem "Preciso remarcar…" |
| c5 | **Chat** → **Helena Prado** → parar na etiqueta **📵** e em "Número errado…" |
| c6 | **Agenda de amanhã** → **Lista de espera** → parar em "Oferecer vagas sozinho pelo WhatsApp" e na lista **Esperando (3)**, **sem ligar** |
| c7 | **Relatório** → bloco de confirmações (confirmaram / cancelaram / sem resposta) |

A cena do 2º lembrete saiu: ele só se liga no /admin, que nunca aparece em vídeo.

**Gravação automática:** `tools/gravador` (cenas em `tools/gravador/cenas/video-2.ts`). A v2-c7 (Relatório) usa o login da gestão.
