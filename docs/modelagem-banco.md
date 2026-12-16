# Banco de dados do Motor de Cotações

A [migration inicial](../supabase/migrations/001_schema_inicial.sql) cria a estrutura, sem dados. As fontes de requisitos são as seções 4 a 8 do playbook, o catálogo local e os [contratos TypeScript](../src/domain/cotacao/tipos.ts).

## Aplicação no Supabase

A versão `dbea4a8` está homologada com as migrations **001–008** aplicadas em produção. A [sequência de instalação](../README.md#3-preparar-o-banco-de-desenvolvimento) descreve o banco completo. As contagens abaixo registram a etapa inicial.

O responsável pelo projeto aplicou manualmente a migration 001 no SQL Editor do Supabase e informou sucesso no PostgreSQL 17.12. As verificações no ambiente real confirmaram 24 tabelas públicas, uma privada, RLS nas 25 tabelas, 46 políticas, extensão `btree_gist` instalada e permissões corretas da RPC `emitir_cotacao`.

Em 15/12/2026, o [importador administrativo](importacao-catalogo.md#validação-no-supabase) confirmou a carga da versão `2026-12-14` pelo Session Pooler com certificado TLS validado. Uma conexão independente de leitura confirmou as [contagens das 25 tabelas](importacao-catalogo.md#contagens-no-supabase-após-o-commit), a integridade do catálogo e as cinco etapas do funil. P01 a P10 passaram antes e depois do COMMIT. Não reaplicar a migration nem repetir a carga inicial nesse ambiente.

### Migration 002 e validação manual da área comercial

O responsável pelo projeto confirmou a aplicação da [migration 002](../supabase/migrations/002_criar_negociacao.sql) no Supabase e conferiu o modo `SECURITY INVOKER` e as permissões de `public.criar_negociacao`. A função executa com os privilégios do chamador, sob RLS, e verifica o perfil de vendedor ativo vinculado a `auth.uid()`. Ela cria ou reutiliza os cadastros e insere a negociação em `novo_lead` na mesma transação.

Na [validação manual da área comercial](area-comercial.md#validação-manual-no-ambiente-real), o vendedor acessou o painel e consultou o Hyundai Creta 2018 na FIPE. Após a criação conjunta, a conferência no PostgreSQL confirmou os R$ 77.829,00 em `veiculos.valor_fipe_centavos` como `7782900`, a titularidade do vendedor e os vínculos entre cliente, veículo e negociação. A negociação passou de `novo_lead` para `em_negociacao` e apareceu no funil. A verificação de reutilização terminou com a pré-seleção dos cadastros, sem criar outra negociação.

## Como uma emissão fica preservada

Uma negociação pertence a um vendedor, reúne um cliente e um veículo e ocupa uma etapa do funil. Cada emissão cria uma linha em `cotacoes`. O preço de uma proposta antiga vem exclusivamente de `retrato`, mesmo se a configuração comercial, o veículo ou o perfil tiver mudado.

```mermaid
erDiagram
    AUTH_USERS ||--o| PERFIS : identifica
    BASES o|--o{ PERFIS : atende
    PERFIS ||--o{ CLIENTES : possui
    CLIENTES ||--o{ VEICULOS : possui
    VEICULOS ||--o{ NEGOCIACOES : participa
    ETAPAS_FUNIL ||--o{ NEGOCIACOES : organiza
    PERFIS ||--o{ NEGOCIACOES : conduz
    NEGOCIACOES ||--o{ COTACOES : recebe
    PERFIS ||--o{ COTACOES : emite
    COTACOES ||--o| PROPOSTAS : publica
```

O esquema `public` reúne as tabelas comerciais e o catálogo. O esquema `cotacao_privado` guarda a importação, o controle de versão e funções auxiliares. O Supabase gerencia a autenticação. Os IDs textuais do catálogo coincidem com os do JSON. Registros operacionais usam UUID. O número comercial da cotação é independente da chave primária e do token da proposta.

## Identidade, carteira e funil

| Tabela | Responsabilidade e cardinalidade |
|---|---|
| `perfis` | Cada perfil usa como PK e FK o ID de um único `auth.users`. Um usuário pode ainda não ter perfil. Cada vendedor deve ter uma base e WhatsApp comercial. Para o administrador ambos são opcionais. Nome, papel e situação ficam no perfil. |
| `clientes` | Um vendedor atende vários clientes. Cada registro guarda nome, celular e e-mail. Não há unicidade global de contato entre carteiras. |
| `veiculos` | Um cliente possui zero ou mais veículos. Cada veículo guarda placa, tipo, marca, modelo, ano opcional, FIPE em centavos e UF de circulação opcional. |
| `etapas_funil` | Uma etapa contém muitas negociações. Ordem única e desfecho opcional de venda ou perda. A carga inicial criou Novo lead, Cotação, Em negociação, Venda e Perdida. |
| `negociacoes` | Uma negociação aponta para um veículo do cliente, um vendedor e uma etapa atual. O mesmo veículo pode participar de várias negociações. Mover no funil altera a etapa. |
| `cotacoes` | Uma negociação recebe zero ou mais emissões. Cada uma tem vendedor, número único, instante, data de cálculo, validade, status e retrato. |
| `propostas` | Cada emissão com preço cria um link. A FK composta exige o vendedor da emissão e o status `ok`. A revogação tem data própria. |

`perfis.whatsapp` guarda o contato comercial em formato internacional, com sinal `+` e 8 a 15 dígitos, sem zero inicial, espaços ou pontuação. O formato brasileiro inclui 55, DDD e número. Normalizar antes de gravar. A restrição verifica a sintaxe. A confirmação de titularidade e da existência da conta no WhatsApp é operacional. Usar somente o contato autorizado para divulgação comercial.

As FKs compostas validam o vendedor nas relações cliente–veículo, veículo–negociação e negociação–cotação. Um ID de outra carteira não permite anexar o respectivo registro. O cliente da negociação é validado junto com o veículo. A base do vendedor é consultada no perfil durante a emissão. O servidor deve desconsiderar qualquer base ou identidade arbitrária enviada pelo navegador.

A UF do veículo preserva a sigla informada. Uma alteração no mapa de regionais não deve exigir reescrever os veículos antigos. O motor aplica R1 a R3 na próxima cotação. A placa não é única globalmente, pois o mesmo veículo pode reaparecer em negócios distintos.

## Catálogo administrativo

| Tabela | Responsabilidade e cardinalidade |
|---|---|
| `regionais` | Uma regional agrupa UFs, planos atendidos e tabelas de preço. |
| `regionais_ufs` | Relação 1:N. Cada sigla cadastrada é PK e pertence a uma só regional. Armazenar em maiúsculas. |
| `bases` | Equipes de vendas com público interno ou externo. |
| `bases_regionais` | Relação N:N entre bases e regionais. A combinação é única. |
| `categorias` | Nome, tipo de veículo e prioridade de desempate única dentro do tipo. |
| `listas_de_veiculos` | Identifica cada lista do JSON. Uma tabela usa uma lista e várias tabelas podem reutilizá-la. |
| `marcas_por_lista` | Uma linha por lista, categoria e marca com ano mínimo opcional. Os vetores de texto preservam grafia, ordem, famílias e versões. |
| `servicos` | Serviço reutilizável com nome, tipo e descrição opcional. |
| `adicionais` | Adicional reutilizável e preço de referência. |
| `conflitos_adicionais` | Autorrelação N:N dirigida. Preserva as declarações de `conflita_com` e proíbe conflito consigo mesmo. O motor verifica todos os marcados, inclusive em conflito unilateral. |
| `planos` | Nome, descrição, tipo e ordem de exibição. |
| `planos_regionais` | Relação N:N de habilitação. O par plano/regional identifica uma composição, inclusive vazia. |
| `planos_servicos` | Uma composição contém vários serviços em posições únicas. O detalhe é específico da posição e da regional. |
| `planos_adicionais` | Uma composição oferece vários adicionais, cada um uma vez, com ordem e preço regional próprios. Este preço prevalece na R19. |
| `tabelas` | Uma regional possui várias vigências. Cada tabela indica lista e adesão padrão. |
| `faixas` | Cada intervalo pertence a uma tabela e categoria. Guarda limites, adesão opcional, rastreador e participação fixa ou percentual. |
| `mensalidades` | Relação N:N entre faixa e plano. Cada par tem um valor original. A ausência do par significa ausência de preço. |
| `cotacao_privado.importacoes` | Arquivo JSONB por versão para manter integralmente o conteúdo lógico recebido, inclusive moeda, notas, campos extras e casos de conferência. Acesso reservado ao processo privilegiado de importação. |
| `cotacao_privado.versao_catalogo` | Uma linha de controle global com contador e indicador de obrigatoriedade. A data do documento de importação continua identificando a carga de origem. |

### Decisões de cálculo e integridade

- Os campos monetários relacionais usam o domínio `centavos` sobre `bigint`, de zero ao maior inteiro seguro do JavaScript. O adaptador deve validar o intervalo e converter valores recebidos como texto sem passar por reais ou ponto flutuante. Rejeitar frações antes de enviar ao PostgreSQL, pois conversões numéricas para inteiro podem arredondar.
- A participação fixa exige apenas centavos. A percentual exige apenas pontos-base inteiros não negativos. A adesão nula herda o padrão. Zero é um preço válido. O cálculo e o arredondamento pertencem ao motor.
- R4 permite vigências sobrepostas. A chave única por regional e início evita empate sem critério definido. A consulta filtra ambas as pontas inclusivas, admite fim nulo e escolhe o início mais recente.
- A extensão `btree_gist` permite combinar as igualdades de tabela e categoria com exclusão por intervalo inclusivo. As faixas 0–100 e 101–200 são válidas. Começar a segunda em 100 compartilharia um centavo e é rejeitado. Lacunas continuam possíveis.
- O teto é o máximo de `fipe_ate_centavos` por tabela e categoria. Conferir esse máximo com o JSON na importação. Não criar faixas artificiais para categorias sem preço. Caminhão dispensa lista na classificação.
- A composição e os preços da faixa são independentes. A R12 usa a interseção das mensalidades com os planos habilitados na regional. Excluir uma habilitação remove seus itens. Excluir uma tabela remove faixas e respectivas mensalidades. Nenhuma dessas ações se propaga às emissões. A migration 006 impede mensalidades entre planos e categorias de tipos de veículo distintos. O motor também verifica essa compatibilidade.
- Os índices atendem busca por regional e vigência, faixa e categoria, relacionamentos inversos, carteira, etapa, histórico por negociação e vendedor e consulta por token. As PKs e restrições únicas já criam índices.

## Importação inicial e montagem de Catalogo

### Procedimento privilegiado

A carga inicial é uma tarefa de manutenção. Usar um processo administrativo pontual com conexão PostgreSQL direta, autenticado como o proprietário da migration e das tabelas. A chave da API `service_role` não concede acesso ao esquema privado nem permissão de escrita em `cotacao_privado.importacoes`. Ignorar RLS não substitui privilégios SQL. Manter as permissões atuais e o esquema privado fora da Data API.

1. Preparar uma conexão segura fora da aplicação com credenciais temporárias ou gerenciadas como segredo. Confirmar o projeto, o banco e o papel efetivo com `select current_database(), current_user`. Verificar que a migration foi aplicada e que a versão ainda não foi carregada.
2. Ler o JSON local no processo de manutenção. Abrir uma única transação com `BEGIN`. Usar parâmetros vinculados pelo driver para executar `insert into cotacao_privado.importacoes (versao, documento) values ($1::date, $2::jsonb)` com a versão do documento e o conteúdo integral. Não registrar o arquivo em logs ou embuti-lo na migration.
3. Na mesma conexão e transação, popular as tabelas na ordem abaixo. Verificar referências, contagens, centavos, tetos e resultados de conferência com a leitura da própria transação. Se alguma etapa falhar, executar `ROLLBACK`, incluindo o registro privado. Confirmar com `COMMIT` somente após todas as validações.
4. Encerrar a conexão privilegiada e remover credenciais temporárias. O papel administrativo da aplicação não substitui o proprietário do banco. Não conceder acesso permanente à importação para facilitar a carga.

### Ordem de carga e reconstrução

JSONB preserva o conteúdo lógico, sem garantir formatação ou ordem de chaves de objetos. Os arquivos da empresa continuam fora do Git.

1. Registrar a versão e o documento completo. Separar `casos_de_conferencia` dos dados usados para cotar.
2. Importar regionais, UFs, bases, vínculos e categorias. Reagrupar as linhas de vínculo em `regionais[].ufs` e `bases[].regionais`.
3. Criar as listas pelas chaves do objeto `listas_de_veiculos`. Expandir marcas por lista e categoria. Na leitura, agrupar pelos dois IDs e devolver os vetores originais. Normalização e desempate permanecem no motor.
4. Importar serviços, adicionais e depois conflitos. Na leitura, produzir `conflita_com` como lista, inclusive quando vazia.
5. Importar planos, habilitações e itens com a posição do array de origem. Montar `planos[].regionais` e `composicao[regional]` com serviços e adicionais em ordem crescente, incluindo detalhes e preços locais.
6. Importar tabelas, faixas e mensalidades. Reconstruir `regional`, `lista_de_veiculos`, `teto_centavos`, a união discriminada de `participacao` e o mapa `mensalidades[plano]`. Converter fim vazio em nulo.
7. Conferir os totais da versão fornecida, com 5 regionais, 8 bases, 6 categorias, 26 serviços, 5 adicionais, 3 planos, 6 tabelas e 298 faixas. Validar o catálogo reconstruído com P01 a P10 antes de liberá-lo. Essas quantidades não são restrições permanentes do esquema.

## Emissão e histórico imutável

A [migration 003](../supabase/migrations/003_catalogo_emissao.sql) foi aplicada manualmente pelo SQL Editor do Supabase. Ela acrescenta a leitura autenticada do catálogo, a conferência do veículo durante a transação e um índice único por negociação e pedido. A assinatura e as permissões de `public.emitir_cotacao` permanecem as da migration 001.

### Validação manual da emissão no Supabase

O responsável pelo projeto conferiu as permissões de `public.catalogo_cotacao` e `public.emitir_cotacao`, os gatilhos e o índice único `cotacoes_por_pedido`. Também confirmou a persistência e o histórico das duas emissões da [validação do cotador](cotador.md#validação-manual-no-supabase-real).

| Cotação | Resultado conferido no ambiente real |
| --- | --- |
| nº 1 | Plano Principal com mensalidade final de R$ 350,15, adesão de R$ 149,90 e proposta vinculada. O retrato permaneceu inalterado quando a FIPE do cadastro passou temporariamente para R$ 79.000,00. O valor original foi restaurado. |
| nº 2 | FIPE fictícia de R$ 1.000.000,00, status `fora_da_tabela`, motivo `acima_do_teto`, lista de planos vazia e nenhuma proposta vinculada. |

O [registro de homologação](implantacao.md) distingue os testes locais das verificações manuais no domínio publicado. A equipe também verificou o isolamento de carteiras durante a validação administrativa.

### Leitura e emissão na versão atual

O servidor autentica o vendedor, confere a negociação e lê o veículo. A RPC `public.catalogo_cotacao_versionado()` reúne o resultado de `public.catalogo_cotacao()` sob RLS e o contador no mesmo snapshot. Antes de emitir, o servidor recalcula e compara o SHA-256 da prévia, sem incluir o contador nessa assinatura. Acrescenta ao resultado o pedido, o nome da categoria, os dados de origem e a versão decimal da releitura em `p_resultado._versao_catalogo`. O formulário não fornece o contador, preços finais ou retratos prontos.

### Chamada transacional

Usar `public.emitir_cotacao(p_negociacao_id uuid, p_vendedor_id uuid, p_resultado jsonb)`. A função retorna uma linha com `cotacao_id`, `numero` e `token_proposta`. Somente `service_role` entre os papéis da aplicação possui `EXECUTE`. A função usa `SECURITY DEFINER`, caminho de busca vazio e objetos qualificados. A migration revoga os privilégios de execução de `PUBLIC`, `anon` e `authenticated` na mesma transação de criação, conforme as [orientações sobre permissões de funções do Supabase](https://supabase.com/docs/guides/database/functions).

A função confere o vendedor ativo, o papel, a titularidade da negociação e a base do resultado. Mantém bloqueios de leitura compartilhados na negociação, no cliente e no perfil até o fim da transação. Na 003, o gatilho `conferir_veiculo` também bloqueia o veículo e a base, compara o veículo com o resultado e verifica os vínculos e os dados comerciais enviados em `_origem`. Remove esse campo auxiliar e preserva o nome da base. Autenticação e cálculo continuam no servidor.

A migration 007 introduziu gatilhos por instrução nas 17 tabelas que compõem o catálogo. O contador avança na transação de escrita e volta ao valor anterior em caso de rollback. A 008 tornou obrigatória a versão para emissões com e sem preço. Após as inserções provisórias, `emitir_cotacao` confere a linha de controle com `FOR SHARE NOWAIT`. Versão ausente, nula, inválida ou divergente, ou conflito no bloqueio da linha, impede a confirmação (`P3003`). Cotação e proposta são desfeitas juntas. O contador fica fora do retrato e da proposta pública.

| Resultado | Gravação | Retorno |
|---|---|---|
| `ok` | Uma cotação e uma proposta na mesma transação | ID, número e UUID do link |
| `fora_da_tabela` | Apenas a cotação com motivo e planos vazios | ID, número e token nulo |
| `erro`, status ausente ou desconhecido | Operação rejeitada | Exceção SQL |

Uma falha ao inserir a proposta desfaz também a cotação. A 003 impede duas emissões com o mesmo `pedido` na mesma negociação. Prévias independentes recebem pedidos distintos. Em caso de dúvida sobre a confirmação, consultar o histórico antes de gerar uma nova prévia. A [proposta pública](proposta-publica.md) reutiliza a relação existente sem nova migration.

### Conteúdo do retrato e privacidade

- `erro` interrompe o fluxo. `fora_da_tabela` registra motivo, veículo, regional, tabela, categoria quando conhecida, teto ou ano de cobertura aplicável e planos vazios. `ok` exige planos e faixa.
- Nos dois estados graváveis, a função preserva em `retrato.cliente.nome`, `retrato.vendedor.nome` e `retrato.vendedor.whatsapp` os valores dos cadastros na emissão. Substitui os objetos `cliente` e `vendedor` eventualmente recebidos. Alterações de cadastro posteriores não mudam esses dados.
- O único campo copiado do cliente é o nome. A proposta pública deve selecionar explicitamente os campos autorizados do retrato e exibir o WhatsApp comercial do vendedor. Nunca divulgar telefone, WhatsApp privado, e-mail ou outros contatos do cliente. Não retornar o JSON integral nem consultar o contato atual para uma proposta antiga.
- O banco gera o número e o instante de emissão. A sequência admite lacunas. A migration 006 rejeita datas futuras em `BEFORE INSERT` segundo `America/Sao_Paulo`. A restrição `CHECK NOT VALID` compara os dados da linha sem revalidar o histórico. A R25 mantém `valida_ate = data + 7`. Datas históricas são permitidas e podem resultar em propostas já expiradas.
- O gatilho acrescenta `numero`, `emitida_em` e `cotado_por` ao JSON, completando o contrato `RegistroCotacao`. O banco confere campos estruturais, status, datas, limites da faixa e valores monetários presentes. A validação completa dos planos, dos descontos e da fidelidade ao catálogo permanece com o motor e o servidor.
- Cada plano conserva nome, serviços em texto, todos os adicionais com preço e seleção, totais, cupom, adesões, mensalidades e indicador de escolha. O histórico usa as cópias no JSON. Não há FKs do retrato para preços mutáveis.
- Perfis de aplicação não recebem permissão para alterar ou excluir cotações. Um gatilho adicional rejeita `UPDATE`, `DELETE` e `TRUNCATE`, inclusive quando RLS é ignorada. Correções exigem outra emissão. O proprietário do esquema mantém poderes de DDL, portanto deve ter acesso restrito.

## Segurança e compartilhamento

| Recurso na Data API | Vendedor ativo | Administrador ativo | Sem sessão ou sem perfil ativo |
|---|---|---|---|
| Perfil | Consulta o próprio | Consulta, cria e altera | Sem acesso |
| Catálogo e etapas | Consulta | Consulta e administra | Sem acesso |
| Clientes | Consulta, cria e edita na própria carteira | Consulta e edita em todas as carteiras, sem criar | Sem acesso |
| Veículos | Consulta, cria e edita na própria carteira | Consulta e edita em todas as carteiras, sem criar | Sem acesso |
| Negociações | Consulta, abre em `novo_lead` e movimenta na própria carteira | Consulta e movimenta em todas as carteiras, sem criar | Sem acesso |
| Cotações e propostas | Consulta as próprias | Consulta todas | Sem acesso |
| Documento de importação | Sem acesso | Sem acesso pela aplicação | Sem acesso |
| Controle de versão | Leitura pela RPC versionada | Leitura pela RPC versionada | Sem acesso |
| `emitir_cotacao` | Solicita pelo servidor, sem execução direta | Sem execução direta | Sem acesso |

A migration 005 restringe as colunas graváveis. Clientes admitem nome, celular e e-mail. Veículos admitem placa, tipo, marca, modelo, ano-modelo, valor FIPE e UF. O vínculo com o cliente entra apenas na criação do veículo. A negociação recebe cliente e veículo na criação e permite atualizar somente `etapa_id`. O banco define identificadores, responsável e datas de criação. A RPC `criar_negociacao` continua como `SECURITY INVOKER`. Nenhum dos dois perfis pode excluir esses registros.

As permissões SQL delimitam operações e as políticas RLS delimitam linhas. O papel vem do perfil ativo vinculado a `auth.uid()`. A função auxiliar de leitura do papel usa `SECURITY DEFINER`, caminho de busca vazio e esquema privado para impedir recursão na política de perfis. Manter esse esquema fora da lista de esquemas expostos. Ver [RLS no Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security) e [controle da Data API](https://supabase.com/docs/guides/database/hardening-data-api).

O primeiro administrador deve ser provisionado por operação confiável após a criação da conta no [Supabase Auth](https://supabase.com/docs/guides/auth/managing-user-data). Não há senha local, promoção por metadados do usuário ou criação automática de administrador. Desativar o perfil preserva o histórico. A FK restringe a remoção do usuário vinculado. As demais contas podem ser provisionadas pelo [painel administrativo](administracao.md).

A migration 004 acrescenta a RPC transacional `public.salvar_configuracao(text,jsonb)` e o gatilho de proteção de `perfis`. Preserva as tabelas, as políticas RLS e o contrato de emissão anteriores.

**Validação manual no Supabase real.** A equipe aplicou a 004 pelo SQL Editor, conferiu as permissões da RPC e confirmou o gatilho `proteger_administrador` habilitado. As alterações temporárias confirmaram a independência entre preço padrão e regional, o uso da mensalidade vigente em nova simulação e a preservação do retrato da cotação nº 1. A equipe restaurou e conferiu os preços das duas vigências diretamente no PostgreSQL.

O provisionamento e a posterior desativação do Vendedor Teste pelo painel confirmaram o isolamento das carteiras, a resposta HTTP 404 ao acessar a cotação de outro vendedor e o bloqueio após desativação. A conferência terminou com 3 perfis (2 ativos), 2 negociações, 2 cotações e 1 proposta. O [relatório do painel](administracao.md#validações-manuais-no-supabase-real) detalha os valores e os cenários.

**Verificações automatizadas locais.** PGlite cobre permissões, rollback, proteção administrativa e imutabilidade. As suítes de navegador usam serviços simulados. O [ensaio PostgreSQL](kf-012.md#ensaio-descartável) usa duas conexões reais em uma instância local descartável.

A proposta utiliza UUID v4 aleatório gerado no banco. O link é uma credencial de posse. A rota `/proposta/[token]` consulta o token exato pelo servidor, rejeita propostas inexistentes ou revogadas e permite acesso até o fim do último dia de validade em Brasília. Evitar tokens em logs. Não existe política anônima nem função pública de consulta no banco. A `service_role` não pode inserir diretamente em `cotacoes` ou `propostas`. A única atualização direta permitida nessas tabelas é a data de revogação da proposta.

## Verificação local

A execução local registrou **358 testes Vitest aprovados**, incluindo os dez casos P01–P10. Os [testes de negociação](../tests/comercial/negociacao.test.ts) usam PGlite e dados fictícios para verificar criação, reutilização, rollback, isolamento e movimentação no funil. Separadamente, `npm run test:concorrencia` passou em PostgreSQL 17.12 com duas sessões independentes, cobrindo a transição 006–008, bloqueios, alterações administrativas, rollback, duplicidade e falha de serialização.

O roteiro histórico [emissao.sql](../supabase/tests/emissao.sql) é destinado à migration inicial em banco descartável. Ele não fornece a versão exigida pela 008. Para validar o contrato atual, use as suítes acima. Nunca execute os roteiros de teste em produção.

## Pré-requisitos da instalação

O banco pressupõe `auth.users`, `auth.uid()`, papéis do Supabase e permissão para habilitar `btree_gist`. As migrations não provisionam usuários. O importador cria as etapas e o catálogo em uma instalação vazia. Não repita a carga em uma base já populada.
