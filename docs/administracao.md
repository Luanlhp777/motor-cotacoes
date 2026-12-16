# Painel administrativo

Na etapa iniciada em 93df446, o perfil do administrador em `/` passou a oferecer acesso a `/admin`. O vendedor continua no início comercial. O painel depende das migrations 001 a 004.

## Acesso e fluxo de dados

- A página chama consultar em src/admin/consulta.ts. Antes de ler qualquer módulo, a função exige exigirAdministrador(), que verifica a identidade no Auth e o perfil ativo no banco. Quem está sem sessão volta ao login e o vendedor volta ao início. Uma falha do serviço exibe uma opção de nova tentativa.
- O servidor usa a sessão sob RLS, seleciona os campos do módulo e pagina em lotes de 250. Apenas identificadores das listas de veículos são necessários. A página renderiza a lista, os filtros e um registro por vez. A composição detalhada é carregada para o par plano e regional escolhido.
- O formulário envia POST, conserva entradas em caso de erro de validação e bloqueia o envio enquanto salva. A Server Action salvar exige novamente o administrador, reconstrói o objeto permitido em src/admin/validacao.ts e invalida /admin após o sucesso. IDs de registros são destinos de edição. A identidade de quem executa vem da sessão.
- O papel de administrador é conferido também em public.salvar_configuracao. A RPC é SECURITY INVOKER, com search_path vazio, relações qualificadas e EXECUTE apenas para authenticated entre os papéis da API. As políticas da 001 continuam obrigatórias. A RPC não usa SQL dinâmico. As permissões diretas de administração sob RLS da 001 permanecem, portanto regras exclusivas do formulário não se aplicam a uma escrita direta por um administrador autorizado.

## Operações do catálogo

| Módulo | Edição e alcance |
| --- | --- |
| Regionais | A seleção mostra o vínculo atual de cada UF. Marcar uma UF de outra regional transfere o vínculo. Desmarcar libera a UF. A chave primária por UF e o UPSERT impedem dupla associação. |
| Bases | Nome, público interno ou externo e substituição do conjunto de regionais na mesma chamada. |
| Serviços | Cadastro e edição de nome, tipo e descrição. Alterar a definição mantém os vínculos pelo ID. |
| Adicionais | O preço padrão sugere o valor inicial de uma nova oferta. Mudá-lo preserva os preços específicos e conflitos. |
| Planos | Salve nome, descrição, tipo e ordem separadamente de cada composição. Escolha uma regional e salve serviços, detalhes, ordens distintas e ofertas com seus preços. A RPC bloqueia o plano e substitui somente a composição selecionada. A retirada de atendimento exige confirmação na tela. |
| Tabelas de preços | A criação associa regional e lista. A edição preserva esses vínculos. O filtro de data considera os dois extremos, fim aberto e início mais recente por regional antes de filtrar por categoria, conforme R4. Sem data, o histórico de vigências fica disponível. |
| Faixas de uma tabela | Salve limites FIPE inclusivos, adesão opcional, participação fixa ou percentual, rastreador e mensalidades. A exclusão GiST da 001 impede interseção inclusive no mesmo extremo dentro de uma categoria e tabela. A atualização das mensalidades integra a mesma transação. |

Os campos em reais usam vírgula decimal e conversão textual para inteiros em centavos. Na participação percentual, 7,55 corresponde a 755 pontos-base. Em branco, a adesão da faixa herda o padrão e uma mensalidade fica ausente. Zero explícito é preservado. É necessária ao menos uma mensalidade por faixa no painel. A disponibilidade para o motor depende do atendimento regional e das mensalidades cadastradas. A lista de veículos e as regras de cálculo permanecem intactas.

Cada salvamento tem sua própria transação. Uma falha em qualquer filho desfaz a substituição e a alteração do registro pai. Criar tabela e cadastrar faixas são etapas separadas. Planeje a vigência para que uma tabela ainda sem faixas não substitua a tabela em uso. Salve antes de mudar de registro. Edições simultâneas do mesmo formulário podem sobrescrever alterações anteriores.

## Usuários e proteção administrativa

A lista apresenta perfis vinculados. A edição de nome, papel, base, WhatsApp e situação usa a sessão. Vendedores precisam de base e WhatsApp internacional. O banco protege o identificador do perfil e impede rebaixar ou inativar o próprio administrador. Para remover privilégios de outro administrador ativo, o gatilho bloqueia uma linha de outro administrador ativo até o fim da transação. Sem essa linha, a operação falha. A 001 não concede DELETE de perfis ao cliente. Não há operação de exclusão de conta no painel.

Para provisionar, confira a titularidade do e-mail antes de enviar. O servidor valida os campos e consulta a base indicada antes de usar [auth.admin.createUser](https://supabase.com/docs/reference/javascript/auth-admin-createuser) com confirmação administrativa do e-mail e senha inicial. O cliente privilegiado existe somente no servidor durante essa operação, sem sessão persistente. O cadastro público continua desativado. A senha não vai para o perfil nem é devolvida. O registro de argumentos das Server Actions no desenvolvimento foi desativado. Use HTTPS e canal seguro para credenciais em produção.

Auth e gravação do perfil são requisições distintas. Após a criação no Auth, a ação usa o ID devolvido para inserir o perfil sob RLS. Só confirma o sucesso ao obter o mesmo ID. Se o vínculo falhar ou a resposta for incerta, confira a conta no Auth e o registro correspondente em perfis antes de repetir. Um responsável autorizado deve verificar a identidade e concluir o vínculo ausente pelo procedimento de provisionamento inicial. Sem perfil ativo o acesso privado é negado. O sistema não apaga contas automaticamente.

## Emissão e concorrência

O retrato e a proposta existentes continuam independentes do catálogo atual. A prévia já compara um SHA-256 que inclui o catálogo ao recalcular antes da emissão. A 003 verifica o veículo e a origem. Ainda é possível uma gravação administrativa entre a leitura final do catálogo e a gravação da cotação.

**Proposta para uma evolução separada, ainda não aplicada.** Manter uma linha de revisão no esquema privado, atualizada por gatilhos de instrução em todas as relações que compõem o catálogo, inclusive escritas diretas e importações. Uma nova RPC de leitura deve obter revisão e catálogo na mesma instrução SQL e no mesmo snapshot. O servidor deve incluir a revisão na assinatura da prévia e enviar à emissão apenas a revisão da última leitura confiável. Dentro da transação de emissão, bloquear a linha de revisão com FOR SHARE até o commit e comparar o valor bloqueado com o recebido. Em caso de ausência ou diferença, recusar a emissão e pedir nova conferência. A transação de edição que atualizar a revisão aguarda as emissões já bloqueadas. Padronizar a ordem dos bloqueios com base e veículo e testar as duas ordens de commit com conexões independentes. Esse desenho preserva o contrato do motor.

## Validações manuais no Supabase real

A equipe confirmou os resultados abaixo durante a revisão manual do painel.

| Cenário | Resultado observado |
| --- | --- |
| Banco de dados | A equipe aplicou a migration 004 pelo SQL Editor, conferiu as permissões da RPC `salvar_configuracao` e confirmou que o gatilho `proteger_administrador` estava habilitado. |
| Navegação e regionais | A equipe percorreu os sete módulos, editou o nome da regional Sudeste e restaurou o nome original. |
| Adicional de vidros | O preço padrão passou de R$ 60,00 para R$ 65,00. A oferta regional permaneceu em R$ 60,00. Ao final, a equipe restaurou o padrão para R$ 60,00. |
| Vigências e simulação | A seleção das vigências históricas funcionou. Na tabela vigente, a mensalidade do Principal passou temporariamente de R$ 329,05 para R$ 330,05. A nova simulação usou R$ 330,05. |
| Histórico e restauração | A cotação nº 1 manteve os preços emitidos, incluindo a mensalidade final de R$ 350,15 e a adesão de R$ 149,90. A equipe restaurou e conferiu diretamente no PostgreSQL os preços das duas vigências. |
| Acesso administrativo | O sistema bloqueou o acesso do vendedor ao painel. |
| Provisionamento e isolamento | A equipe provisionou o Vendedor Teste pelo painel. A nova carteira estava vazia e os registros de outros vendedores permaneceram isolados. O acesso direto à cotação de outro vendedor retornou HTTP 404. |
| Desativação | Após a desativação do Vendedor Teste, o sistema bloqueou seu acesso. |

Ao fim da validação manual, havia 3 perfis, dos quais 2 ativos, 2 negociações, 2 cotações e 1 proposta.

## Verificações automatizadas locais

- npm.cmd run test:all executa Vitest. Os testes administrativos usam perfis, registros e serviços fictícios. PGlite aplica as quatro migrations em memória e verifica permissões, edição, rollback, proteção de perfis e preservação do retrato e da proposta. A suíte de conferência preexistente usa o arquivo oficial local para P01 a P10, inclusive via RPC com a 004 presente.
- npm.cmd run test:admin e npm.cmd run test:proposta executam separadamente Next em desenvolvimento e Edge sem janela, com API simulada em loopback. O teste administrativo verifica a navegação, o envio de formulários, o provisionamento simulado, os redirecionamentos, a vigência, o tratamento de erro e a ausência de rolagem lateral em 320, 360 e 1280 px. Não execute os dois ao mesmo tempo ou junto com outro next dev ou a geração de tipos.
- Complete a verificação com npm.cmd run lint, npx.cmd tsc --noEmit, npm.cmd run build e git diff --check. Os testes locais usam serviços simulados e não acessam o Supabase remoto.

## Validações pendentes

Ainda é preciso testar a concorrência entre edição do catálogo e emissão com conexões PostgreSQL independentes, validar o acesso e os cookies no domínio HTTPS publicado e conferir o layout em dispositivos físicos.
