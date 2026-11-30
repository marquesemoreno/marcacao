# Vídeo 3 — Agenda do dia, chegada, senhas e TV (gravação)

Grave **num dia útil**, logo depois de rodar o seed: a agenda de "hoje" é montada em volta da hora em que ele roda.
Logins: recepção (`npm run login`) e médico (`npm run login -- medico`, livia@clinicavida.demo).
As cenas no celular usam o link da ficha que o seed salva em `narracao/.auth/demo-links.json`.

## Falas para a voz (um arquivo por cena)

**v3-c1**
Esta é a agenda do dia. Cada médico, cada horário, quem confirmou, quem já chegou e quem está atrasado.

**v3-c2**
Na visão da semana, o gestor vê a carga de cada médico e onde ainda sobra horário.

**v3-c3**
Antes de vir, o paciente recebe a ficha pelo WhatsApp e preenche no celular. Na recepção, ninguém precisa digitar tudo de novo.

**v3-c4**
Chegou na clínica? É só tocar em "Cheguei" no mesmo link, e a senha aparece na hora.

**v3-c5**
A fila de chegada aparece na hora para a recepção, na ordem certa, com o tempo de espera de cada paciente.

**v3-c6**
Quando é a vez dele, a recepção toca em "Chamar"…

**v3-c6b**
…e a TV da sala de espera mostra a senha, o nome e o consultório, e chama em voz alta.

**v3-c7**
O médico vê a ficha prévia só dos pacientes dele do dia. E cada acesso fica registrado.

**v3-c8**
Ele chama pelo consultório, e a agenda acompanha: em atendimento, atendido.

**v3-c9**
Menos papel, menos fila no balcão e uma sala de espera organizada.

## O que cada cena mostra

| Cena | Tela |
|------|------|
| c1 | Agenda › Dia (hoje): os chips de situação e os cartões |
| c2 | Agenda › Semana |
| c3 | Celular: link da ficha → preencher duas respostas → enviar |
| c4 | Celular: o mesmo link → **Cheguei** → senha |
| c5 | Agenda: painel "Recepção agora" com quem está aguardando |
| c6 | Agenda: **Chamar** no primeiro da fila |
| c6b | TV da sala de espera (link do seed) com a chamada |
| c7 | Login do médico → ficha prévia de um paciente de hoje |
| c8 | Médico: chamar → em atendimento → atendido |
| c9 | Agenda do dia de novo |

As cenas c3, c4, c6 e c8 mudam a demo: para regravar, rode o seed de novo.
