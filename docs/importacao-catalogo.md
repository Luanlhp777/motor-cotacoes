# Carga inicial do catálogo

Em 15/12/2026, após a aplicação manual do [esquema 001](modelagem-banco.md#aplicação-no-supabase), o importador confirmou a versão `2026-12-14` no Supabase na primeira execução. A carga inicial está concluída. Não repetir a operação nesse ambiente.

## Validação no Supabase

O cliente PostgreSQL usou o Session Pooler com TLS e `rejectUnauthorized: true`. A variável `NODE_EXTRA_CA_CERTS` foi configurada antes de iniciar o Node.js com o certificado da autoridade fornecido pelo Supabase. A validação do certificado passou na carga e na conexão independente de conferência.

Antes do `COMMIT`, o importador comparou o catálogo relacional com a origem, validou as cinco etapas e aprovou os dez casos oficiais. Após a confirmação, uma nova conexão abriu uma transação `REPEATABLE READ READ ONLY`. A leitura confirmou um único registro privado, recebido às 14h10min10s de Brasília, com conteúdo JSONB equivalente ao documento original. O catálogo reconstruído das tabelas públicas também coincidiu integralmente com a origem.

Na segunda conferência, as entradas e os resultados esperados vieram do registro privado. O motor usou exclusivamente o catálogo reconstruído das tabelas públicas. Todos os campos esperados coincidiram nas duas execuções.

| Casos | Resultado após o COMMIT | Aprovados |
|---|---|---:|
| P01, P02, P03, P04, P05, P07, P08 e P10 | `ok` | 8/8 |
| P06 | `fora_da_tabela` por `acima_do_teto` | 1/1 |
| P09 | `fora_da_tabela` por `nao_coberto` | 1/1 |

O `ROLLBACK` encerrou apenas a transação de leitura. A conexão foi fechada.

## Teste local

Na raiz do projeto, com as dependências instaladas e o arquivo oficial em `reference/dados.json`, executar `npm.cmd run test:importacao -- --reporter=verbose`. A suíte cria bancos em memória, simula os papéis do Supabase, aplica a migration original e encerra cada instância. Não requer acesso à rede, credenciais nem um servidor PostgreSQL. Não gera cópias do arquivo no projeto.

`npm.cmd run test:all` executa também os testes unitários e a conferência direta. As suítes de conferência e importação dependem do arquivo local ignorado pelo Git. Para testar somente o domínio com dados sintéticos, usar `npm.cmd test`.

## Procedimento para um ambiente vazio

1. Confirmar o ambiente de destino e a autorização para a carga. Não reaplicar a migration. O catálogo e o funil devem estar vazios. O processo não faz atualização, substituição ou exclusão.
2. No Node.js 24 do projeto, fornecer `CATALOGO_IMPORT_DATABASE_URL` no ambiente do processo ou no arquivo local `.env.importacao.local`, ignorado por `.env*`. A variável do processo tem precedência. Usar uma URL PostgreSQL direta com usuário proprietário da migration, senha, host, porta e banco. Codificar caracteres reservados nas credenciais. O script não admite parâmetros de consulta ou fragmento na URL. A conexão usa TLS com verificação do certificado. Se necessário, fornecer o caminho da CA confiável em `NODE_EXTRA_CA_CERTS` no ambiente antes de iniciar o Node.
3. Não usar a chave de API `service_role`, contas de aplicação nem variáveis `NEXT_PUBLIC_*`. Evitar segredos no terminal, nos logs e no repositório. Executar `npm.cmd run importar:catalogo` somente no momento autorizado. Esse comando grava no destino configurado. Para simular a carga, usar exclusivamente o comando de teste.
4. Conferir o código de saída, a tabela de contagens e os identificadores dos casos. O script imprime o relatório somente após o COMMIT. Remover o segredo do ambiente de manutenção ao terminar. Se houver perda de conexão durante a confirmação, consultar a versão na tabela privada antes de decidir sobre uma nova tentativa.

## Garantias e limites

- O [script](../scripts/importar-catalogo.ts) usa um único `pg.Client` dedicado e o encerra em `finally`. O [importador](../scripts/catalogo/importar.ts) exige que o usuário efetivo seja o proprietário da tabela privada. Não conceder novas permissões durante a carga.
- A origem enviada como parâmetro é o texto completo do JSON. A coluna JSONB guarda o conteúdo lógico, incluindo notas e casos, sem garantir formatação, espaços ou ordem das chaves de objetos.
- A chave primária da versão impede duplicidade, inclusive sob concorrência. Uma tentativa repetida encerra a operação sem atualizar o documento existente. A carga inicial também recusa tabelas de catálogo ou funil ocupadas, mesmo para uma versão diferente.
- Depois do registro privado, a transação bloqueia escritas concorrentes nas tabelas de destino. Os [lotes](../scripts/catalogo/linhas.ts) usam nomes fixos definidos pelo código e dados passados em parâmetros JSONB. Cada faixa recebe um UUID associado às respectivas mensalidades. As posições dos serviços e adicionais seguem os índices dos arrays.
- O [adaptador](../src/infra/catalogo/postgres.ts) expõe `carregarCatalogo(db)`. Em produção, fornecer um cliente ou pool PostgreSQL com leitura autorizada nas tabelas públicas. O adaptador usa uma única consulta, sem leitura do arquivo ou da tabela de importações. Dentro da carga, ele recebe a mesma conexão da transação para enxergar os dados ainda não confirmados.
- Antes do COMMIT, o processo verifica o documento privado, as contagens, as cinco etapas e a equivalência do catálogo completo. A comparação desconsidera a ordem de conjuntos sem coluna de posição. Mantém a ordem de composição, famílias e versões. O teto é derivado das faixas e conferido contra a origem.
- P01 a P10 são obrigatórios. O motor recebe exclusivamente o catálogo relacional reconstruído. A comparação verifica cada campo esperado, inclusive valores nulos, ordem e comprimento das listas. Qualquer falha antes do COMMIT provoca ROLLBACK. Erros de leitura e formato detectados antes do BEGIN não gravam dados.
- O processo inicializa Novo lead, Cotação, Em negociação, Venda e Perdida nessa ordem. Apenas as duas últimas têm desfecho. Não cria contas, clientes, veículos comerciais, negociações, cotações ou propostas.

## Contagens no Supabase após o COMMIT

As contagens das 25 tabelas foram obtidas na conexão independente, sem filtragem por RLS. O importador calcula as quantidades esperadas a partir dos lotes. A conferência também verificou que as seis tabelas operacionais permaneceram vazias.

| Tabela | Esperada | Obtida |
|---|---:|---:|
| cotacao_privado.importacoes | 1 | 1 |
| regionais | 5 | 5 |
| regionais_ufs | 27 | 27 |
| bases | 8 | 8 |
| bases_regionais | 40 | 40 |
| categorias | 6 | 6 |
| listas_de_veiculos | 6 | 6 |
| marcas_por_lista | 472 | 472 |
| servicos | 26 | 26 |
| adicionais | 5 | 5 |
| conflitos_adicionais | 0 | 0 |
| planos | 3 | 3 |
| planos_regionais | 15 | 15 |
| planos_servicos | 298 | 298 |
| planos_adicionais | 70 | 70 |
| tabelas | 6 | 6 |
| faixas | 298 | 298 |
| mensalidades | 388 | 388 |
| etapas_funil | 5 | 5 |
| perfis | 0 | 0 |
| clientes | 0 | 0 |
| veiculos | 0 | 0 |
| negociacoes | 0 | 0 |
| cotacoes | 0 | 0 |
| propostas | 0 | 0 |

Os 472 registros de marcas contêm 1.883 famílias e 14.209 versões. O arquivo desta etapa não declara conflitos. Um teste acrescenta um conflito em memória para verificar a direção do vínculo e preserva o arquivo original.
