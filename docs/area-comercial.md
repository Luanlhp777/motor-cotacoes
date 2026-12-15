# Área comercial

Implementação a partir de `9c494b9`, do manual oficial, das seções 4 a 6 do playbook, do contrato do catálogo e da [modelagem](modelagem-banco.md). A autenticação segue [autenticacao.md](autenticacao.md). A aplicação comercial não lê os arquivos de referência. Não há dependências novas.

## Fluxo do vendedor

| Rota | Responsabilidade |
| --- | --- |
| `/` | Negociações em aberto, criadas hoje, vendas, total, últimas cinco e distribuição por etapa. O menu de perfil contém a identificação, a base e a saída. O administrador conserva sua tela de perfil. |
| `/negociacoes` | Busca e filtro de etapa. As abas Clientes e Veículos permitem consultar, cadastrar, editar e iniciar uma negociação com a seleção preenchida. |
| `/negociacoes/nova` | Cliente novo ou existente, veículo novo ou do cliente escolhido. Trocar o cliente limpa a seleção do veículo. |
| `/negociacoes/[id]` | Dados da negociação, edição dos cadastros compartilhados e alteração da etapa. IDs inválidos ou sem visibilidade retornam 404. |
| `/funil` | Agrupamento e contagem na ordem do banco, com acesso aos detalhes e mudança de etapa por cartão. |
| `/api/fipe` | Consulta autenticada por tipo e códigos da FIPE. |

Em aberto soma etapas sem desfecho. Vendas conta negociações atualmente no desfecho venda. Apenas o indicador Criadas hoje usa a data de criação do dia em America/Sao_Paulo. A modelagem não registra o momento da mudança para venda. Sem emissão nesta etapa, não há métrica de propostas enviadas.

As etapas são Novo lead, Cotação, Em negociação, Venda e Perdida. É possível mover entre quaisquer das cinco, inclusive reabrir. Mover para Cotação não emite documentos. A edição altera o cadastro usado por todas as negociações vinculadas. Não há transferência de titularidade. A reutilização é explícita, sem deduplicação automática por nome ou placa.

## Segurança e persistência

- `src/comercial/consultas.ts` obtém o contexto com `exigirVendedor()`, perfil ativo e base vinculada no servidor. As consultas usam a sessão Supabase sob RLS e filtro pelo vendedor. A leitura da negociação passa pelo veículo para chegar ao cliente, conforme as chaves compostas da migration 001.
- `src/app/comercial-actions.ts` verifica o acesso a cada ação. Edição e mudança de etapa exigem ID e vendedor da sessão, com confirmação da linha retornada. Inserções avulsas gravam um único registro. As chaves compostas vinculam veículo, cliente e vendedor. Os parâmetros da URL servem apenas para pré-seleção entre registros visíveis.
- `src/comercial/dados.ts` valida campos no servidor. Exige nome, celular brasileiro com DDD, e-mail, placa brasileira antiga ou Mercosul, tipo, marca, modelo, ano de 1886 até o próximo ano e UF brasileira. O valor em reais aceita vírgula decimal e pontos de milhar, com até duas casas. A conversão concatena dígitos e limita o resultado a inteiros seguros não negativos, de acordo com o domínio SQL.
- O servidor lê em lotes de 500 com ordenação estável. A busca local e os indicadores usam a carteira inteira do vendedor. A lista exibe 20 itens por vez. Para carteiras grandes, avaliar filtros, agregação e paginação no banco.

### Migration 002 aplicada no Supabase

`supabase/migrations/002_criar_negociacao.sql` adiciona somente a função `public.criar_negociacao(uuid, uuid, jsonb, jsonb)` e suas permissões. A criação de negociações depende dessa RPC. A migration 001 e as etapas preexistentes são pré-requisitos. Não repetir a importação.

A função é SECURITY INVOKER com caminho de busca vazio e execução concedida a authenticated. Verifica o vendedor por auth.uid(), perfil e base sob RLS. Para cada cadastro aceita exclusivamente um ID existente ou um objeto novo. Verifica a titularidade e o vínculo do veículo. Insere o necessário e cria em `novo_lead` na mesma transação, retornando o UUID. Qualquer exceção desfaz todas as inserções da chamada. Não existe tentativa alternativa de gravar por partes. Cada chamada bem-sucedida representa uma nova negociação.

## FIPE

O handler exige vendedor antes da consulta e responde com `private, no-store`. O adaptador em `src/comercial/fipe.ts` segue a [API FIPE v2](https://fipe.api.br/docs/api/fipe). Usa destino fixo em fipe.parallelum.com.br, sem chave, com códigos validados e sem redirecionamentos. Somente tipo, marca, modelo e ano/combustível identificam a consulta externa. A requisição pública ao provedor configura revalidação em uma hora.

Cada consulta tem limite de oito segundos. Seleção inválida gera 400, limite do provedor gera 429, indisponibilidade ou resposta incorreta gera 502 e timeout gera 504. O formulário cancela buscas substituídas e limpa o resultado anterior ao mudar a seleção. O vendedor pode repetir ou informar todos os campos manualmente. O preço permanece editável.

### Veículos zero-quilômetro

Conforme a [documentação da FIPE API](https://fipe.api.br/docs/comece-aqui), `32000` identifica um veículo zero km. A lista mantém as opções convencionais e especiais, por exemplo `2026-5` e `32000-5`. A consulta do preço usa o código selecionado completo, incluindo o combustível. Para anos convencionais, o ano retornado deve continuar coincidindo com o solicitado.

Na consulta zero km, o adaptador aproveita um `modelYear` real válido quando fornecido. Se o campo vier ausente, inválido ou igual a `32000`, a resposta traz `ano: null` e preserva marca, modelo e preço em centavos. O formulário deixa o ano-modelo em branco e solicita o preenchimento manual. O servidor rejeita o ano vazio e o identificador `32000` antes da gravação. Preço ausente ou inválido continua gerando erro.

## Validação manual no ambiente real

O responsável pelo projeto confirmou os seguintes resultados no Supabase e na aplicação com a conta de vendedor.

| Cenário | Resultado observado |
| --- | --- |
| Banco | Migration 002 aplicada com sucesso. Modo `SECURITY INVOKER` e permissões de `public.criar_negociacao` conferidos. |
| Painel | A conta de vendedor carregou o painel comercial. |
| FIPE real | A consulta do Hyundai Creta 2018 retornou R$ 77.829,00 na ocasião do teste. |
| Criação conjunta | A operação criou cliente, veículo e negociação. A conferência no PostgreSQL confirmou `7782900` centavos no veículo, a titularidade do vendedor e os vínculos entre os registros. |
| Funil | A negociação passou de Novo lead para Em negociação e foi exibida no funil. |
| Reutilização | O formulário abriu com o cliente e o veículo existentes pré-selecionados. Nenhuma segunda negociação foi criada. |

## Testes automatizados e verificações locais

- `npm.cmd run test:all` passou em 149 testes, incluindo os 89 anteriores à área comercial. A etapa comercial cobre 18 de validação, 23 da FIPE, 9 de ações e acesso e 10 com PGlite. Oito testes da FIPE cobrem a correção para zero km. Para a suíte completa são necessários os arquivos locais de referência dos testes anteriores.
- No Edge com serviços simulados, a seleção de zero km limpou o ano anterior, exigiu o ano-modelo manual e manteve a marca, o modelo e o preço após o preenchimento.
- `tests/comercial/negociacao.test.ts` executa 001 e 002 em memória com perfis fictícios e troca de papel e sessão. Verifica titularidade, reutilização, etapas, centavos e rollback inclusive com falha no último insert.
- `npm.cmd run lint`, `npx.cmd tsc --noEmit` e `npm.cmd run build` passaram.
- Verificação complementar no Edge local, fora da suíte Vitest, com autenticação, Data API e consulta FIPE simuladas. As telas foram verificadas em larguras de 320, 360 e 1280 px. Foram exercitados o preenchimento FIPE, erro 429 após uma seleção válida, preenchimento manual, criação, detalhe, envio de mudança de etapa e reutilização de veículo.
- A cobertura de falhas da FIPE, zero km, rollback, isolamento entre vendedores e gravação de outra negociação com cadastros existentes é local. Esses cenários ficaram fora da validação manual informada.
