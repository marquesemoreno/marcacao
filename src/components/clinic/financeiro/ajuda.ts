import type { SecaoFin } from "./secoes";

/** "Como funciona" de cada página do Financeiro: a documentação do que a página faz e de cada botão.
 * É a fonte única: o pop-up lê daqui. Mudou a tela, muda o texto no mesmo commit. */
export type AjudaPagina = { resumo: string; itens: { nome: string; texto: string }[]; regras: string[] };

/** Botões do topo, iguais em toda página. */
export const AJUDA_COMUM: AjudaPagina["itens"] = [
  { nome: "Ocultar valores", texto: "Borra todos os valores do Financeiro neste navegador, para mostrar a tela a alguém. Vale até clicar de novo." },
  { nome: "Buscar (atalho /)", texto: "Procura paciente, telefone ou conversa em todo o painel." },
];

export const AJUDA_FIN: Partial<Record<SecaoFin | "aprovar", AjudaPagina>> = {
  inicio: {
    resumo:
      "O painel do dia: o que precisa de atenção no financeiro e quanto vence nos próximos dias. Cada cartão leva à página onde o assunto se resolve. Só a gestão vê o financeiro.",
    itens: [
      { nome: "Caixa de entrada", texto: "Boletos e notas enviados que ainda não viraram conta: quantos esperam ser lançados e quantos esperam uma resposta." },
      { nome: "Aguardando aprovação", texto: "Contas que esperam a gestão aprovar. Abre a página Aprovar pagamentos. Sem escritório de BPO, a gestão lança e já aprova." },
      { nome: "Vencidas sem pagamento", texto: "Contas cujo vencimento passou sem pagamento registrado. Confira se já foram pagas e registre o pagamento." },
      { nome: "Banco a identificar", texto: "Aparece quando há valor do extrato sem dono. Abre a Conciliação para dizer de quem é." },
      { nome: "Faltou lançar este mês", texto: "Aparece quando uma conta obrigatória (aluguel, luz, contador…) ainda não foi lançada no mês. Abre Cadastros." },
      { nome: "Vencem hoje, Em até 3 dias, Em até 7 dias", texto: "Quanto vence em cada prazo, contando hoje. Abrem Contas a pagar." },
      { nome: "Vencimento neste mês e Total em aberto", texto: "O que vence no mês e tudo o que ainda não foi pago, de rascunho a agendada." },
      { nome: "Fluxo de caixa do mês e DRE do mês", texto: "Atalhos para os resultados do mês." },
    ],
    regras: ["Os números desta página são de contas a pagar. Contas a receber ficam na página Contas a receber."],
  },

  caixa: {
    resumo:
      "Mande a foto ou o PDF do boleto, ou o XML da nota fiscal. O sistema lê quem cobra, o valor e o vencimento, e a conta a pagar sai pronta para conferir.",
    itens: [
      { nome: "Enviar documento", texto: "Escolhe a foto, o PDF ou o XML. A linha digitável do boleto é conferida pelos dígitos; a IA só completa o resto (quem cobra, vencimento da conta de consumo)." },
      { nome: "Lançar conta", texto: "Abre a conta a pagar já preenchida com o que foi lido. Confira e lance." },
      { nome: "Pedir informação", texto: "Escreve uma pergunta sobre o documento (ex.: é de qual unidade?). Ele fica esperando informação até alguém responder." },
      { nome: "Responder", texto: "Aparece no documento que espera informação. A resposta fica junto do documento." },
      { nome: "Ler de novo", texto: "Pede uma nova leitura do arquivo." },
      { nome: "Descartar e Restaurar", texto: "Descartar tira o documento da fila, com o motivo (ex.: não é conta, já paga). Restaurar traz de volta." },
      { nome: "Ver também os tratados", texto: "Mostra também os documentos já lançados ou descartados." },
    ],
    regras: [
      "O mesmo arquivo ou o mesmo boleto não entra duas vezes.",
      "Nada vira conta sozinho: alguém confere e clica em Lançar conta.",
      "Os botões mudam com o papel de cada pessoa: quem só envia documentos não lança nem descarta.",
    ],
  },

  pagar: {
    resumo:
      "Todas as contas a pagar da empresa: lançar, dividir entre centros de custo, aprovar, pagar e acompanhar até o extrato do banco. Cada conta passa por etapas: Rascunho → Aguardando aprovação → Aprovado → Agendado → Pago → Conciliado.",
    itens: [
      { nome: "Nova conta a pagar", texto: "Abre o formulário: descrição, fornecedor, nº do documento, valor, emissão, vencimento, forma de pagamento, competência e rateio." },
      { nome: "No mês e Anual (IPTU, seguro, licença)", texto: "Competência: o mês em que a despesa entra na DRE. Anual divide o valor pelos meses (o IPTU entra 1/12 por mês), pago à vista ou não." },
      { nome: "Rateio", texto: "Divide a conta entre contas do plano e centros de custo, por percentual ou valor; os centavos sempre fecham. A conta do plano pode vir sugerida pelas palavras-chave: clique em “usar”." },
      { nome: "Paga por (reembolsar a)", texto: "Quando um sócio ou funcionário pagou do próprio bolso. A conta fica marcada “reembolsar a …” e aparece no filtro Reembolsos." },
      { nome: "Cartão", texto: "Compra no cartão de crédito da empresa: o vencimento passa a ser o da fatura, calculado pelo dia de fechamento, e fica travado." },
      { nome: "Repetir todo mês", texto: "Cria uma conta por mês até o mês escolhido (aluguel, internet…)." },
      { nome: "Esta conta já foi paga", texto: "Lança, aprova e registra o pagamento de uma vez: de qual conta saiu, a data e o valor pago. Não vale para compra no cartão." },
      { nome: "Lançar em rascunho", texto: "Grava a conta como rascunho. Depois, Enviar segue para aprovação; para a gestão, o botão já se chama Aprovar." },
      { nome: "Filtros (Todas, Aprovado, Conciliado, Reembolsos…)", texto: "Mostram só as contas daquela etapa." },
      { nome: "Editar e Corrigir", texto: "Mudam a conta em rascunho ou rejeitada." },
      { nome: "Aprovar e Rejeitar", texto: "Para quem aprova. Rejeitar pede o motivo e devolve a conta ao escritório." },
      { nome: "Marcar como agendado e Desagendar", texto: "Registram que o pagamento foi (ou deixou de estar) agendado no banco." },
      { nome: "Caixinha de seleção e Pagar contas selecionadas", texto: "Paga uma ou várias contas aprovadas de uma vez: conta de onde sai o dinheiro, data, valor pago, desconto, juros e multa. Pagar menos que o total deixa “falta R$ …”." },
      { nome: "Faturas do cartão › Pagar fatura", texto: "Abre o pagamento com todas as compras da fatura e a conta que paga o cartão." },
      { nome: "Estornar pagamento", texto: "Desfaz o pagamento, com o motivo. O estorno fica registrado no histórico." },
      { nome: "anexar comprovante", texto: "Guarda o comprovante do pagamento junto da conta." },
      { nome: "Cancelar", texto: "Cancela a conta, com o motivo." },
      { nome: "Repetições › Parar repetição", texto: "Cancela as contas futuras da série que ainda não foram pagas." },
      { nome: "Alçada de aprovação", texto: "Até quanto o sistema aprova sozinho (com a opção “só fornecedor já aprovado antes”) e acima de quanto a aprovação pede o código do app de verificação. Salvar alçada grava." },
      { nome: "Auditoria dos lançamentos", texto: "Lista o que está errado ou esquecido: vencida sem pagamento, baixa faltando no débito automático ou cartão, conta em grupo errado, paga em parte, valor fora da média e sem centro de custo. Corrija antes de fechar o mês." },
    ],
    regras: [
      "Conta com pagamento não se cancela: estorne o pagamento antes.",
      "Sem escritório de BPO, a gestão lança e já aprova.",
      "Conciliado quer dizer que o pagamento bateu com o extrato do banco.",
      "Mês fechado não aceita mudança.",
    ],
  },

  receber: {
    resumo:
      "Receitas que o sistema da clínica não traz: aluguel de sala, venda, repasse. A conta já nasce aprovada (“A receber”) e entra na DRE pela competência.",
    itens: [
      { nome: "Nova conta a receber", texto: "Abre o formulário: descrição, cliente, valor, vencimento, forma (Pix por padrão), competência e rateio. Só aparecem contas de receita do plano que não vêm do sistema da clínica." },
      { nome: "Repetir todo mês", texto: "Cria uma conta a receber por mês até o mês escolhido." },
      { nome: "Lançar a receber", texto: "Grava a conta, já pronta para receber." },
      { nome: "Filtros (Todas, A receber…)", texto: "Mostram só as contas daquela etapa." },
      { nome: "Caixinha de seleção e Receber contas selecionadas", texto: "Registra o que entrou: conta onde entrou, data, valor recebido, desconto, juros e multa. Receber menos que o total deixa “falta R$ …”." },
      { nome: "Editar", texto: "Corrige a conta enquanto nada foi recebido." },
      { nome: "Cancelar", texto: "Cancela a conta, com o motivo, enquanto nada foi recebido." },
      { nome: "Estornar recebimento", texto: "Desfaz o recebimento, com o motivo. O estorno fica registrado no histórico." },
      { nome: "anexar comprovante", texto: "Guarda o comprovante do recebimento junto da conta." },
    ],
    regras: [
      "Receita que já vem do sistema da clínica não se lança aqui: contaria em dobro.",
      "Conta com recebimento não se edita nem se cancela: estorne o recebimento antes.",
      "Juros e multa recebidos entram na DRE como receita financeira; desconto concedido, como despesa.",
      "A entrada no extrato do banco pode virar o recebimento direto na Conciliação.",
    ],
  },
};
