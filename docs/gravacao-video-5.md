# Vídeo 5 — Disparos e régua automática (gravação)

Login de **gestão** (`npm run login -- gestao`, demo@clinicavida.demo): Configurar e Relatório pedem gestão.
Nada é enviado: a cena c3 cria um **rascunho** "Check-up de dezembro" e abre o Iniciar só para mostrar o aviso, depois
cancela. A c6 liga o Pós-consulta da régua (o robô das 8h pula a demo). Para regravar limpo, rode o seed de novo.

## Falas para a voz (um arquivo por cena)

**v5-c1**
Disparos são as mensagens em massa da clínica: campanha de check-up, aviso de feriado, Outubro Rosa.

**v5-c2**
No WhatsApp oficial, toda campanha usa um modelo aprovado pela Meta. Você escolhe o público e o modelo, e o sistema preenche o nome de cada paciente.

**v5-c4b**
Na dúvida sobre qual texto funciona melhor? Escolha até três modelos, e cada paciente recebe um deles, sorteado.

**v5-c3**
Campanha de marketing só vai para quem autorizou receber. Quem não autorizou fica de fora, e a clínica cumpre a LGPD sem precisar lembrar disso.

**v5-c4**
O envio é espaçado e acontece só em horário comercial, dentro do limite da Meta, para proteger o número da clínica.

**v5-c5**
Depois, você vê quantos pacientes responderam e quantos agendaram por causa da campanha.

**v5-c5b**
E o relatório mostra qual modelo teve mais respostas e mais agendamentos, com um aviso quando a amostra ainda é pequena.

**v5-c6**
E tem a régua automática: agradecimento depois da consulta, lembrete de retorno, convite para quem sumiu há meses e mensagem de aniversário. Liga uma vez e funciona sozinho.

**v5-c7**
A pesquisa de satisfação também vai sozinha, e a nota aparece no relatório.

**v5-c8**
Paciente que volta é o paciente mais barato que existe.

## O que cada cena mostra

| Cena | Tela |
|------|------|
| c1 | Disparos › Concluídas: cartão "Check-up de novembro" |
| c2 | Nova campanha: nome, lista colada (9 pacientes demo), Continuar, modelo "Checkup novembro" e prévia |
| c4b | Testar outros modelos: "curto" e "pergunta", com as prévias |
| c3 | Criar rascunho → Iniciar → aviso de quem não deu consentimento |
| c4 | No mesmo diálogo: "Como é o ritmo" → Cancelar (nada é enviado) |
| c5 | Relatório › Campanhas de disparo: Responderam / Agendaram do "Check-up de novembro" |
| c5b | A tabela por modelo e o aviso de amostra pequena |
| c6 | Configurar › Régua automática: Pós-consulta, modelo, dias, prévia "Amanhã às 8h", ligar e salvar |
| c7 | Relatório: Satisfação (NPS) |
| c8 | Disparos de novo |
