import type { ReactNode } from "react";

export const metadata = {
  title: "Política de Privacidade | Conecta Saúde",
  description: "Como o Conecta Saúde coleta, usa, compartilha, guarda e protege dados de clínicas e pacientes.",
};

const UPDATED = "10 de dezembro de 2026";

function Section({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-lg font-semibold text-slate-900">
        {n}. {title}
      </h2>
      <div className="mt-2 flex flex-col gap-2">{children}</div>
    </section>
  );
}

const ext = { className: "underline", target: "_blank", rel: "noreferrer" } as const;

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
      <h1 className="text-3xl font-bold tracking-tight text-slate-900">Política de Privacidade</h1>
      <p className="mt-2 text-sm text-slate-500">Conecta Saúde · TIVDC Tecnologia da Informação · Última atualização: {UPDATED}</p>

      <div className="mt-8 flex flex-col gap-6 text-sm leading-relaxed text-slate-600">
        <Section n={1} title="Quem somos e o que é o Conecta Saúde">
          <p>
            O Conecta Saúde (conectasaudevc.com.br) é um sistema de gestão de relacionamento (CRM) para clínicas médicas,
            mantido pela TIVDC Tecnologia da Informação. As clínicas usam o sistema para atender pacientes pelo WhatsApp
            e pelo Instagram, organizar a agenda e a recepção, enviar confirmações e lembretes de consulta, acompanhar a
            origem dos pacientes e as próprias campanhas de anúncio, e controlar o financeiro.
          </p>
          <p>
            <strong>Papéis na LGPD:</strong> para os dados dos pacientes, a clínica é a controladora (decide por que e como
            os dados são tratados) e a TIVDC é a operadora, que trata os dados em nome da clínica e segundo as instruções
            dela. Para os dados de cadastro das clínicas e dos seus usuários, e para os visitantes deste site, a TIVDC é a
            controladora.
          </p>
        </Section>

        <Section n={2} title="Quais dados tratamos">
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <strong>Usuários das clínicas:</strong> nome, e-mail, telefone, função, senha (guardada só como hash) e
              registros de acesso (data, hora e endereço IP), para login, segurança e auditoria.
            </li>
            <li>
              <strong>Pacientes, em nome da clínica:</strong> nome, telefone, mensagens trocadas com a clínica, dados de
              agendamento e, quando a clínica cadastra, CPF, data de nascimento, endereço, convênio, responsável legal e
              observações da recepção. Consentimentos dados pelo paciente (atendimento por IA, mensagens de marketing por
              WhatsApp, SMS ou e-mail) também ficam registrados.
            </li>
            <li>
              <strong>Origem do contato:</strong> canal e campanha de onde o paciente veio e, quando ele chega por um
              anúncio no site da clínica, o identificador do clique criado pela plataforma de anúncio (gclid, gbraid,
              wbraid ou fbclid) e os parâmetros utm. Não guardamos a página visitada, o referenciador nem o IP do clique.
            </li>
            <li>
              <strong>Contas conectadas pela clínica:</strong> autorizações (tokens) da API oficial do WhatsApp, do
              Instagram, do Google Ads e da Meta Ads, além de números agregados das campanhas (ver item 5).
            </li>
            <li>
              <strong>Visitantes do site:</strong> os dados que a pessoa informa ao pedir uma demonstração (nome,
              clínica, cidade, telefone, e-mail).
            </li>
          </ul>
        </Section>

        <Section n={3} title="Para que usamos os dados">
          <ul className="list-disc space-y-1 pl-5">
            <li>Prestar o serviço contratado pela clínica: atendimento, agenda, confirmações, lembretes, relatórios e financeiro.</li>
            <li>Enviar mensagens operacionais ao paciente (confirmação, lembrete, chamada na recepção) em nome da clínica.</li>
            <li>Enviar mensagens de marketing da clínica somente a quem consentiu, com opção de sair a qualquer momento.</li>
            <li>Mostrar à clínica de onde vêm os pacientes e quanto cada campanha de anúncio trouxe de agendamentos.</li>
            <li>Manter a segurança do sistema, prevenir fraude e cumprir obrigações legais e regulatórias.</li>
          </ul>
          <p>
            Não vendemos dados pessoais, não usamos dados dos pacientes para nossa própria publicidade e não juntamos dados
            de uma clínica com os de outra.
          </p>
        </Section>

        <Section n={4} title="Inteligência artificial">
          <p>
            Quando a clínica liga os recursos de IA (sugestão de resposta, entendimento das confirmações, atendimento fora
            do horário), o texto das mensagens é enviado a provedores de IA para gerar a resposta. Antes do envio,
            mascaramos CPF, telefone, e-mail e outros identificadores. O atendimento automatizado só acontece depois do
            aceite do paciente, e as respostas passam por travas que impedem diagnóstico, indicação de remédio ou promessa
            de resultado. Os provedores contratados não usam esses dados para treinar os seus modelos.
          </p>
        </Section>

        <Section n={5} title="Contas de anúncio das clínicas (Google Ads e Meta Ads)">
          <p>
            A clínica pode conectar ao Conecta Saúde a própria conta do Google Ads (autorizando com a conta Google que
            administra os anúncios) e a própria conta de anúncios da Meta (Facebook e Instagram). Só a gestão da clínica
            faz essa conexão, e ela pode ser desfeita a qualquer momento na tela Marketing › Contas de anúncio.
          </p>
          <p>
            <strong>O que acessamos:</strong> o nome, o identificador e a moeda da conta de anúncios e, por campanha,
            impressões, cliques e valor investido nos últimos 30 dias, para mostrar esses números no painel da própria
            clínica. Não criamos, alteramos nem pausamos anúncios e não lemos dados de pessoas das plataformas.
          </p>
          <p>
            <strong>O que enviamos:</strong> quando um paciente que chegou por um anúncio agenda (e, se a clínica
            escolher, comparece), enviamos à plataforma daquela clínica apenas o tipo do evento, a data e hora e o
            identificador do clique criado pela própria plataforma (gclid ou fbclid). Nunca enviamos nome, telefone,
            e-mail, CPF ou qualquer dado de saúde. A clínica pode limitar o envio a pacientes que deram consentimento de
            marketing.
          </p>
          <p>
            <strong>Como guardamos:</strong> as autorizações ficam criptografadas no servidor (AES-256), nunca aparecem na
            tela e são usadas só para as funções acima. Ao desconectar, apagamos a autorização e, no caso do Google,
            pedimos ao Google que a revogue. A clínica também pode revogar em{" "}
            <a href="https://myaccount.google.com/permissions" {...ext}>
              myaccount.google.com/permissions
            </a>{" "}
            ou nas configurações do Gerenciador de Negócios da Meta. O histórico das sincronizações (só contagens e erros)
            é apagado após 90 dias.
          </p>
          <p>
            Os dados recebidos das APIs do Google não são vendidos, não são usados para publicidade de terceiros nem para
            treinar modelos de inteligência artificial e não são lidos por pessoas, salvo com autorização da clínica, por
            segurança ou por exigência legal. O uso e a transferência, para qualquer outro aplicativo, de informações
            recebidas das APIs do Google seguem a{" "}
            <a href="https://developers.google.com/terms/api-services-user-data-policy" {...ext}>
              Política de Dados do Usuário dos Serviços de API do Google
            </a>
            , incluindo os requisitos de Uso Limitado.
          </p>
        </Section>

        <Section n={6} title="Com quem compartilhamos">
          <p>
            Só com prestadores necessários para o serviço funcionar, sob contrato e cada um apenas com o que precisa:
            hospedagem e banco de dados em nuvem, cópia de segurança, monitoramento de erros, envio de e-mail e SMS, conexão do WhatsApp, Meta
            (WhatsApp, Instagram e Meta Ads), Google (Google Ads) e provedores de inteligência artificial. Alguns ficam
            fora do Brasil; nesses casos a transferência segue o art. 33 da LGPD, com cláusulas contratuais e medidas de
            segurança equivalentes. Também podemos compartilhar dados por ordem judicial ou exigência legal.
          </p>
        </Section>

        <Section n={7} title="Por quanto tempo guardamos">
          <ul className="list-disc space-y-1 pl-5">
            <li>Dados de pacientes: enquanto a clínica for cliente, ou até ela pedir a exclusão, respeitados os prazos legais da clínica.</li>
            <li>Identificadores de clique de anúncio: 90 dias.</li>
            <li>Histórico de login: 6 meses. Tentativas de senha errada e links de recuperação vencidos: apagados automaticamente.</li>
            <li>Ao fim do contrato, os dados da clínica são devolvidos a ela, quando pedido, e depois apagados.</li>
          </ul>
        </Section>

        <Section n={8} title="Segurança">
          <p>
            Conexões criptografadas (HTTPS), tokens e chaves de integração criptografados no banco, senhas com hash,
            verificação em duas etapas, separação rigorosa entre clínicas, registro de quem acessou a ficha de cada
            paciente, permissões por função (gestão, recepção, médico) e cópias de segurança diárias.
          </p>
        </Section>

        <Section n={9} title="Direitos do titular (LGPD)">
          <p>
            Pela Lei nº 13.709/2018, você pode pedir confirmação do tratamento, acesso, correção, portabilidade,
            anonimização ou exclusão dos seus dados, informação sobre compartilhamento e revogação de consentimento. Se você
            é paciente, o pedido pode ser feito direto à clínica ou a nós, e nós o encaminhamos à clínica responsável. Veja
            também a página de{" "}
            <a href="/exclusao-de-dados" className="underline">
              exclusão de dados
            </a>
            .
          </p>
        </Section>

        <Section n={10} title="Cookies">
          <p>
            Usamos apenas cookies necessários para manter o login e a segurança da sessão. Não usamos cookies de publicidade
            no painel.
          </p>
        </Section>

        <Section n={11} title="Contato e alterações">
          <p>
            Encarregado de dados e suporte:{" "}
            <a href="mailto:suporte@tivdc.com.br" className="underline">
              suporte@tivdc.com.br
            </a>
            . Se esta política mudar, a data no topo é atualizada e as clínicas são avisadas das mudanças relevantes.
          </p>
        </Section>
      </div>
    </main>
  );
}
