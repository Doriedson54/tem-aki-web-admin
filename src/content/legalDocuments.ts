import { appMeta } from "../config/appMeta";

/**
 * Fonte única de conteúdo dos documentos legais.
 *
 * Este módulo é consumido pelo site, pelo PWA e pelo TWA Android, garantindo
 * que exista um único texto por documento em toda a plataforma.
 *
 * O conteúdo é estruturado em seções para permitir renderização semântica
 * (títulos, listas e links acessíveis). Links inline usam a sintaxe
 * `[rótulo](destino)`, onde `destino` pode ser uma rota interna ("/..."),
 * um `mailto:`, um `tel:` ou uma URL externa.
 */

export type LegalBlock =
  | { type: "paragraph"; text: string }
  | { type: "list"; items: string[] };

export interface LegalSection {
  id: string;
  heading: string;
  blocks: LegalBlock[];
}

export interface LegalDocument {
  slug: string;
  title: string;
  updatedAt: string;
  summary: string[];
  sections: LegalSection[];
}

const updatedAt = "15/11/2026";

const contactEmail = `[${appMeta.developer.email}](mailto:${appMeta.developer.email})`;
const contactPhone = `[${appMeta.developer.phoneLabel}](tel:${appMeta.developer.phoneHref})`;

export const termsOfServiceDocument: LegalDocument = {
  slug: "termos-de-servico",
  title: "Termos de Serviço",
  updatedAt,
  summary: [
    "Estes Termos de Serviço regulam o uso da plataforma Tem Aki no Bairro, disponível no site, no aplicativo instalável (PWA) e no aplicativo Android distribuído pela Google Play (TWA).",
    "Ao utilizar a plataforma ou cadastrar um estabelecimento, você declara ter lido e aceito as condições descritas neste documento.",
  ],
  sections: [
    {
      id: "sobre-o-servico",
      heading: "1. Sobre o serviço",
      blocks: [
        {
          type: "paragraph",
          text: "O Tem Aki no Bairro é um diretório digital que aproxima moradores de comércios, prestadores de serviços, profissionais liberais e instituições locais, permitindo consultar informações públicas dos estabelecimentos cadastrados.",
        },
        {
          type: "paragraph",
          text: "A operação começou no Residencial Nova Terra, em São José de Ribamar (MA), e prevê expansão progressiva para outros bairros de São José de Ribamar, para São Luís e para demais municípios da Grande São Luís. A expansão ocorre de forma gradual e não há, nesta fase, garantia de cobertura de localidades ainda não incorporadas.",
        },
      ],
    },
    {
      id: "cadastro-de-estabelecimentos",
      heading: "2. Cadastro de estabelecimentos",
      blocks: [
        {
          type: "paragraph",
          text: "O cadastro é realizado por responsável autorizado pelo estabelecimento, que se compromete a fornecer informações verdadeiras, completas e atualizadas.",
        },
        {
          type: "paragraph",
          text: "O responsável pelo cadastro responde pela veracidade dos dados informados e pela manutenção das informações publicadas.",
        },
      ],
    },
    {
      id: "responsabilidades-do-estabelecimento",
      heading: "3. Responsabilidades do estabelecimento",
      blocks: [
        {
          type: "list",
          items: [
            "Manter as informações do cadastro corretas e atualizadas;",
            "Possuir direito ou autorização sobre imagens, marca e demais conteúdos enviados;",
            "Não publicar conteúdo ilegal, enganoso, ofensivo ou que viole direitos de terceiros;",
            "Responder pelas informações, produtos, serviços e ofertas divulgadas no cadastro.",
          ],
        },
      ],
    },
    {
      id: "responsabilidades-do-usuario",
      heading: "4. Responsabilidades do usuário",
      blocks: [
        {
          type: "list",
          items: [
            "Utilizar a plataforma de forma lícita e respeitosa;",
            "Não tentar burlar mecanismos de segurança ou acessar áreas restritas indevidamente;",
            "Não publicar avaliações, comentários ou conteúdos falsos, ofensivos ou abusivos;",
            "Respeitar os direitos dos demais usuários e dos estabelecimentos.",
          ],
        },
      ],
    },
    {
      id: "gratuidade-e-inicio-da-cobranca",
      heading: "5. Gratuidade e início da cobrança",
      blocks: [
        {
          type: "paragraph",
          text: "O uso do aplicativo pelos usuários e o cadastro dos estabelecimentos são gratuitos até dezembro de 2026.",
        },
        {
          type: "paragraph",
          text: "A partir de janeiro de 2027, está prevista a cobrança de mensalidade para manutenção dos cadastros ativos. Para os estabelecimentos já cadastrados, o primeiro vencimento ocorre em 15/01/2027.",
        },
        {
          type: "paragraph",
          text: "Novos cadastros realizados durante o período de cobrança permanecem gratuitos até o próximo dia 15 seguinte à data do cadastro, quando passa a valer a mensalidade.",
        },
      ],
    },
    {
      id: "mensalidade",
      heading: "6. Mensalidade",
      blocks: [
        {
          type: "paragraph",
          text: "O valor da mensalidade é de R$ 25,00 (vinte e cinco reais) por estabelecimento.",
        },
        {
          type: "paragraph",
          text: "A cobrança é independente da quantidade de anúncios, produtos, serviços ou bairros em que o estabelecimento atua. Não há cobrança adicional por bairro ou endereço no modelo comercial atualmente definido.",
        },
        {
          type: "paragraph",
          text: "O pagamento pode ser feito por PIX ou transferência bancária.",
        },
      ],
    },
    {
      id: "vencimento-tolerancia-inadimplencia",
      heading: "7. Vencimento, tolerância e inadimplência",
      blocks: [
        {
          type: "paragraph",
          text: "O vencimento da mensalidade ocorre no dia 15 de cada mês.",
        },
        {
          type: "paragraph",
          text: "Há tolerância de 5 (cinco) dias corridos após o vencimento.",
        },
        {
          type: "paragraph",
          text: "A partir do dia 21, em caso de inadimplência, a visibilidade pública do cadastro poderá ser suspensa.",
        },
        {
          type: "paragraph",
          text: "Durante a suspensão, os dados do cadastro e o acesso administrativo são preservados.",
        },
        {
          type: "paragraph",
          text: "O cadastro é reativado após a confirmação do pagamento.",
        },
      ],
    },
    {
      id: "comprovacao-de-pagamento",
      heading: "8. Comprovação de pagamento",
      blocks: [
        {
          type: "paragraph",
          text: "A comprovação do pagamento pode ser enviada pelo WhatsApp ou pelo painel administrativo, e a confirmação do recebimento é realizada pela administração.",
        },
        {
          type: "paragraph",
          text: "Nesta fase não há integração automática com bancos, PIX ou WhatsApp: a conferência do pagamento é feita manualmente pela administração.",
        },
      ],
    },
    {
      id: "reajuste",
      heading: "9. Reajuste",
      blocks: [
        {
          type: "paragraph",
          text: "Eventual reajuste da mensalidade será comunicado com antecedência mínima de 30 (trinta) dias.",
        },
      ],
    },
    {
      id: "cancelamento",
      heading: "10. Cancelamento",
      blocks: [
        {
          type: "paragraph",
          text: "O responsável pode solicitar o cancelamento do cadastro a qualquer momento. Após o cancelamento, não haverá cobranças futuras.",
        },
        {
          type: "paragraph",
          text: "O cancelamento encerra o cadastro e interrompe a cobrança. Determinados registros podem ser preservados para cumprimento de obrigações legais, conforme a [Política de Privacidade](/politica-de-privacidade).",
        },
      ],
    },
    {
      id: "avaliacoes-e-comentarios",
      heading: "11. Avaliações e comentários",
      blocks: [
        {
          type: "paragraph",
          text: "Usuários podem enviar avaliações e comentários, que passam por moderação antes da publicação. Conteúdos que violem estes Termos podem ser recusados ou removidos.",
        },
      ],
    },
    {
      id: "conteudo-e-condutas-proibidas",
      heading: "12. Conteúdo e condutas proibidas",
      blocks: [
        {
          type: "list",
          items: [
            "Conteúdo ilegal, ofensivo, discriminatório ou enganoso;",
            "Envio de spam ou de informações em massa não solicitadas;",
            "Uso indevido de dados pessoais ou de conteúdo de terceiros;",
            "Qualquer conduta que comprometa a segurança ou o funcionamento da plataforma.",
          ],
        },
      ],
    },
    {
      id: "limitacao-de-responsabilidade",
      heading: "13. Limitação de responsabilidade",
      blocks: [
        {
          type: "paragraph",
          text: "O Tem Aki no Bairro atua como diretório e vitrine de estabelecimentos e não é parte nas relações comerciais estabelecidas entre usuários e estabelecimentos.",
        },
        {
          type: "paragraph",
          text: "Não nos responsabilizamos por negociações, produtos ou serviços ofertados pelos estabelecimentos, nem por eventuais indisponibilidades técnicas da plataforma.",
        },
      ],
    },
    {
      id: "alteracoes-destes-termos",
      heading: "14. Alterações destes Termos",
      blocks: [
        {
          type: "paragraph",
          text: "Estes Termos podem ser atualizados periodicamente. A data da última atualização é indicada no início do documento. O uso contínuo da plataforma após alterações implica concordância com a versão vigente.",
        },
      ],
    },
    {
      id: "contato",
      heading: "15. Contato",
      blocks: [
        {
          type: "paragraph",
          text: `Para dúvidas sobre estes Termos de Serviço, entre em contato: ${appMeta.developer.name} — ${contactEmail} — ${contactPhone}.`,
        },
        {
          type: "paragraph",
          text: "Consulte também a [Política de Privacidade](/politica-de-privacidade).",
        },
      ],
    },
  ],
};

export const privacyPolicyDocument: LegalDocument = {
  slug: "politica-de-privacidade",
  title: "Política de Privacidade",
  updatedAt,
  summary: [
    "Esta Política explica como o Tem Aki no Bairro coleta, utiliza, armazena e protege dados pessoais, em conformidade com a Lei Geral de Proteção de Dados Pessoais (LGPD — Lei nº 13.709/2018).",
    "Aplica-se ao site, ao aplicativo instalável (PWA) e ao aplicativo Android distribuído pela Google Play (TWA).",
  ],
  sections: [
    {
      id: "sobre-esta-politica",
      heading: "1. Sobre esta Política e o serviço",
      blocks: [
        {
          type: "paragraph",
          text: "O Tem Aki no Bairro é um diretório digital que reúne comércios, prestadores de serviços, profissionais liberais e instituições locais, permitindo que moradores consultem informações públicas dos estabelecimentos cadastrados.",
        },
        {
          type: "paragraph",
          text: "A operação começou no Residencial Nova Terra, em São José de Ribamar (MA), e prevê expansão progressiva para outros bairros de São José de Ribamar, para São Luís e para demais municípios da Grande São Luís.",
        },
      ],
    },
    {
      id: "controlador-e-contato",
      heading: "2. Controlador e contato",
      blocks: [
        {
          type: "paragraph",
          text: "O controlador dos dados pessoais tratados na plataforma é Doriedson de Jesus Barros Serra (Doriedson Serra), pessoa física, sem CNPJ, responsável pelo Tem Aki no Bairro.",
        },
        {
          type: "paragraph",
          text: `Endereço do controlador: ${appMeta.developer.address}.`,
        },
        {
          type: "paragraph",
          text: `Solicitações relacionadas a dados pessoais podem ser feitas pelos canais de contato: ${contactEmail} — ${contactPhone}.`,
        },
      ],
    },
    {
      id: "dados-de-estabelecimentos",
      heading: "3. Dados de estabelecimentos e responsáveis",
      blocks: [
        {
          type: "paragraph",
          text: "No cadastro de estabelecimentos, podem ser tratados dados como nome do negócio, descrição, produto ou serviço principal, categoria, subcategoria, endereço, bairro, cidade, estado, CEP, coordenadas geográficas (latitude e longitude), horário de funcionamento, telefone, WhatsApp, e-mail, site, redes sociais e imagens de capa e logo.",
        },
        {
          type: "paragraph",
          text: "Esses dados podem incluir informações do responsável pelo cadastro e são utilizados para compor o diretório e para permitir o contato entre usuários e estabelecimentos.",
        },
      ],
    },
    {
      id: "contas-autenticacao-perfis",
      heading: "4. Contas, autenticação e perfis",
      blocks: [
        {
          type: "paragraph",
          text: "Para acesso a áreas restritas, são tratados dados de conta, como nome, e-mail, senha e perfil de acesso. A autenticação e o armazenamento de credenciais são realizados pelo Supabase.",
        },
      ],
    },
    {
      id: "identificador-de-visitante",
      heading: "5. Identificador de visitante",
      blocks: [
        {
          type: "paragraph",
          text: "Para apoiar estatísticas de uso, a plataforma gera um identificador técnico de visitante (um UUID aleatório), armazenado no próprio navegador do dispositivo (localStorage) e reutilizado nas visitas seguintes.",
        },
        {
          type: "paragraph",
          text: "Esse identificador é pseudonimizado: não contém nome, e-mail, telefone, endereço IP bruto nem impressão digital do dispositivo, mas permite correlacionar eventos atribuídos ao mesmo visitante ou dispositivo. Ele é utilizado apenas para distinguir visitas e produzir estatísticas, permanecendo no dispositivo até que o usuário limpe os dados do navegador.",
        },
        {
          type: "paragraph",
          text: "No servidor, os eventos associados ao identificador são mantidos por até 90 (noventa) dias, conforme a seção sobre eventos de interação.",
        },
      ],
    },
    {
      id: "eventos-de-interacao",
      heading: "6. Eventos de interação",
      blocks: [
        {
          type: "paragraph",
          text: "Registramos eventos de interação com os estabelecimentos, como visualização de perfil, cliques em telefone, WhatsApp e mapa, compartilhamento e favorito. Esses eventos podem ser associados ao identificador de visitante e à origem do acesso, com a finalidade de medir o uso da plataforma e melhorar o serviço.",
        },
        {
          type: "paragraph",
          text: "Os eventos individuais são mantidos por até 90 (noventa) dias. Após esse prazo, as contagens necessárias são consolidadas em estatísticas agregadas por estabelecimento e tipo de evento, e os registros individuais, incluindo o identificador de visitante, são eliminados.",
        },
        {
          type: "paragraph",
          text: "As estatísticas preservadas não permitem identificar nem reconstruir o comportamento individual de visitantes. A consolidação e a eliminação são realizadas por rotina controlada, executada pela administração, e não de forma automática e imediata.",
        },
      ],
    },
    {
      id: "leads",
      heading: "7. Leads",
      blocks: [
        {
          type: "paragraph",
          text: "Em determinados formulários, o visitante pode informar nome e WhatsApp (e, quando aplicável, o termo pesquisado). Esses dados são coletados exclusivamente para atender à solicitação de contato feita pelo próprio visitante.",
        },
        {
          type: "paragraph",
          text: "Os dados de contato não são utilizados para publicidade ou promoções, e o simples preenchimento do formulário não autoriza o envio de comunicações desse tipo.",
        },
        {
          type: "paragraph",
          text: "O atendimento é encerrado por conclusão explícita, registrada pela administração. Ao ser concluído, o nome e o número de WhatsApp são anonimizados (removidos), a data do encerramento é registrada e preservam-se apenas estatísticas agregadas que não identificam o titular.",
        },
      ],
    },
    {
      id: "avaliacoes-e-comentarios",
      heading: "8. Avaliações e comentários",
      blocks: [
        {
          type: "paragraph",
          text: "Usuários podem enviar avaliações e comentários, com nome ou apelido, nota e texto.",
        },
        {
          type: "paragraph",
          text: "Antes da conclusão do envio, o usuário é informado de que o nome ou apelido informado poderá ser exibido publicamente junto à avaliação. O envio só se completa após essa manifestação de ciência, registrada com data e horário. Caso o usuário não manifeste concordância, o envio é recusado.",
        },
        {
          type: "paragraph",
          text: "Os conteúdos passam por moderação e são exibidos publicamente somente após aprovação.",
        },
      ],
    },
    {
      id: "favoritos",
      heading: "9. Favoritos",
      blocks: [
        {
          type: "paragraph",
          text: "Os favoritos podem existir de duas formas. No site, para usuários autenticados, os favoritos são vinculados à conta e armazenados no servidor. No aplicativo instalável (PWA), os favoritos podem ser mantidos localmente no próprio dispositivo e não são enviados ao servidor.",
        },
        {
          type: "paragraph",
          text: "O usuário pode remover favoritos a qualquer momento: no site, pela própria interface, o que exclui o vínculo no servidor; no dispositivo, ao remover o item ou limpar os dados do navegador. Se a conta for encerrada, os favoritos vinculados a ela deixam de ser acessíveis.",
        },
      ],
    },
    {
      id: "imagens-e-armazenamento-publico",
      heading: "10. Imagens e armazenamento público",
      blocks: [
        {
          type: "paragraph",
          text: "Imagens enviadas no cadastro (capa e logo) são armazenadas em serviço de armazenamento do Supabase e podem ser exibidas publicamente como parte das informações do estabelecimento.",
        },
        {
          type: "paragraph",
          text: "As imagens podem ser removidas pela administração quando o estabelecimento ou a imagem correspondente é excluído, incluindo a remoção do arquivo no armazenamento, de forma controlada e com tratamento de falhas parciais. A exclusão física de um estabelecimento é uma operação restrita, executada pela administração mediante confirmação, e remove também os arquivos de imagem vinculados.",
        },
        {
          type: "paragraph",
          text: "Estabelecimentos podem ser suspensos, desativados ou encerrados sem exclusão imediata dos dados. Nesses casos, a visibilidade pública é ocultada e os registros são preservados até eventual exclusão física, que depende de confirmação específica.",
        },
      ],
    },
    {
      id: "localizacao-comercial",
      heading: "11. Localização comercial dos estabelecimentos",
      blocks: [
        {
          type: "paragraph",
          text: "O endereço e as coordenadas geográficas dos estabelecimentos são dados comerciais utilizados para exibir a localização no mapa e organizar o diretório. Trata-se da localização do estabelecimento, e não da localização pessoal do visitante.",
        },
      ],
    },
    {
      id: "geolocalizacao-do-visitante",
      heading: "12. Geolocalização do visitante",
      blocks: [
        {
          type: "paragraph",
          text: "Algumas funcionalidades, como o mapa e a lista de estabelecimentos próximos, podem solicitar a localização do seu dispositivo. Essa informação só é obtida com a sua autorização no navegador e é utilizada temporariamente, em memória, apenas para centralizar o mapa e ordenar resultados por proximidade.",
        },
        {
          type: "paragraph",
          text: "A localização do visitante não é armazenada em nossos bancos de dados. Ela é distinta do endereço e das coordenadas do estabelecimento registrados no cadastro, que são dados comerciais.",
        },
      ],
    },
    {
      id: "finalidades-do-tratamento",
      heading: "13. Finalidades do tratamento",
      blocks: [
        {
          type: "list",
          items: [
            "Autenticação e acesso a áreas restritas;",
            "Cadastro, manutenção e exibição pública de estabelecimentos;",
            "Contato entre usuários e estabelecimentos;",
            "Medição de visitas e interações e melhoria da plataforma;",
            "Moderação de avaliações e comentários;",
            "Cumprimento de obrigações legais e regulatórias aplicáveis.",
          ],
        },
        {
          type: "paragraph",
          text: "O tratamento é realizado com base nas hipóteses legais previstas na LGPD, conforme a finalidade aplicável a cada operação.",
        },
      ],
    },
    {
      id: "compartilhamento-de-dados",
      heading: "14. Compartilhamento de dados",
      blocks: [
        {
          type: "paragraph",
          text: "O Tem Aki no Bairro não comercializa dados pessoais.",
        },
        {
          type: "paragraph",
          text: "Utilizamos prestadores de serviços para viabilizar o funcionamento da plataforma, entre eles o Supabase (autenticação, banco de dados e armazenamento de imagens) e a Vercel (hospedagem do site e das funções de backend). Esses provedores tratam os dados por nossa conta, na medida necessária à prestação dos serviços contratados.",
        },
        {
          type: "paragraph",
          text: "Informações de estabelecimentos podem ser exibidas publicamente quando essa for a finalidade natural do serviço, permitindo que moradores encontrem negócios e serviços locais.",
        },
      ],
    },
    {
      id: "armazenamento-e-seguranca",
      heading: "15. Armazenamento e segurança",
      blocks: [
        {
          type: "paragraph",
          text: "Os dados são armazenados com a utilização do Supabase, incluindo o armazenamento de imagens.",
        },
        {
          type: "paragraph",
          text: "Adotamos medidas razoáveis de segurança administrativas e técnicas para proteger os dados contra acesso não autorizado, uso indevido, alteração, divulgação ou destruição indevida. Ainda assim, nenhum sistema é totalmente isento de riscos, razão pela qual recomendamos que os usuários também adotem boas práticas de segurança.",
        },
        {
          type: "paragraph",
          text: "Os dados são mantidos pelo tempo necessário ao cumprimento das finalidades descritas nesta Política e das obrigações legais e regulatórias aplicáveis.",
        },
        {
          type: "paragraph",
          text: "Contas e cadastros podem ser suspensos, desativados ou encerrados. O encerramento não implica necessariamente a eliminação imediata de todos os registros, que podem ser preservados para cumprimento de obrigações legais, exercício de direitos e prevenção a fraudes, sendo a eliminação realizada quando cabível.",
        },
      ],
    },
    {
      id: "armazenamento-local",
      heading: "16. Armazenamento local no dispositivo",
      blocks: [
        {
          type: "paragraph",
          text: "A plataforma utiliza armazenamento local do navegador (localStorage) para manter a sessão de autenticação, preferências de favoritos, o identificador de visitante e informações auxiliares de formulários. Esses recursos são próprios do funcionamento do serviço.",
        },
      ],
    },
    {
      id: "mensalidades",
      heading: "17. Mensalidades (planejado)",
      blocks: [
        {
          type: "paragraph",
          text: "A partir de janeiro de 2027, está prevista a cobrança de mensalidade para manutenção dos cadastros de estabelecimentos. Quando essa etapa for implementada, poderão ser tratados dados necessários à identificação do pagador, ao controle dos pagamentos e ao registro de eventuais comprovantes enviados.",
        },
        {
          type: "paragraph",
          text: "Nesta fase, não há cobrança automática nem integração com bancos, PIX ou WhatsApp; a conferência dos pagamentos é feita pela administração.",
        },
      ],
    },
    {
      id: "direitos-do-titular",
      heading: "18. Direitos do titular",
      blocks: [
        {
          type: "paragraph",
          text: "Nos termos da LGPD, o titular pode solicitar, observadas as obrigações legais e regulatórias aplicáveis:",
        },
        {
          type: "list",
          items: [
            "Confirmação da existência de tratamento;",
            "Acesso aos dados;",
            "Correção de dados incompletos, inexatos ou desatualizados;",
            "Anonimização, bloqueio ou eliminação de dados desnecessários, excessivos ou tratados em desconformidade;",
            "Informação sobre o compartilhamento de dados;",
            "Eliminação de dados pessoais, quando cabível.",
          ],
        },
        {
          type: "paragraph",
          text: "As solicitações podem ser feitas pelos canais de contato indicados nesta Política.",
        },
      ],
    },
    {
      id: "alteracoes-desta-politica",
      heading: "19. Alterações desta Política",
      blocks: [
        {
          type: "paragraph",
          text: "Esta Política pode ser atualizada periodicamente para refletir melhorias da plataforma, mudanças operacionais ou atualizações legais. A data da última atualização é indicada no início do documento, e recomendamos a consulta periódica desta página.",
        },
      ],
    },
    {
      id: "contato",
      heading: "20. Contato",
      blocks: [
        {
          type: "paragraph",
          text: `Para dúvidas, solicitações relacionadas à privacidade ou exercício de direitos previstos na LGPD, entre em contato: ${appMeta.developer.name} — ${contactEmail} — ${contactPhone}.`,
        },
        {
          type: "paragraph",
          text: "Consulte também os [Termos de Serviço](/terms-of-use).",
        },
      ],
    },
  ],
};
