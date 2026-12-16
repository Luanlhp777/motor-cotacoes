# KartFlux

**Tecnologia que acelera negócios.**

KartFlux é uma plataforma demonstrativa de cotações veiculares e gestão comercial. O vendedor acompanha a negociação desde o primeiro contato, compara planos e emite uma proposta que o cliente pode consultar sem criar uma conta. O administrador configura o catálogo e gerencia o acesso da equipe.

[**Abrir o KartFlux**](https://kartflux.vercel.app) · [Implantação e homologação](docs/implantacao.md) · [Identidade visual](docs/identidade-visual.md)

A área interna exige uma conta provisionada e um perfil ativo. KartFlux é uma identidade fictícia deste projeto e não representa uma empresa de proteção veicular.

**Entrega do desafio técnico da Pancore.** A versão `dbea4a8` foi homologada em produção com as migrations 001–008. A validação local registrou 358 testes Vitest aprovados, incluindo os dez casos oficiais P01–P10. O ensaio de concorrência passou separadamente em PostgreSQL 17.12.

## Fluxo de trabalho

| Acesso | Funcionalidades |
| --- | --- |
| Vendedor | Indicadores da carteira, consulta e edição de clientes e veículos, reaproveitamento de cadastros, negociações e movimentação pelo funil. |
| Vendedor | Consulta FIPE por marca, modelo e ano, preenchimento manual, simulação por data, comparação de coberturas, ajustes por plano, emissão e histórico. |
| Administrador | Gestão de regionais, bases, serviços, adicionais, planos, tabelas de preços e usuários. |
| Cliente com link válido | Consulta da proposta, comparação de planos, expansão de coberturas e contato com o vendedor pelo WhatsApp. |

A negociação começa em **Novo lead**. As demais etapas são **Cotação**, **Em negociação**, **Venda** e **Perdida**. No histórico, o vendedor pode abrir, copiar ou compartilhar uma proposta disponível. Abrir o WhatsApp não comprova envio ou entrega da mensagem.

## Arquitetura

A aplicação usa Next.js 16 com App Router, React 19, TypeScript e Tailwind CSS 4. O Supabase fornece Auth e PostgreSQL. A aplicação usa `@supabase/ssr` e `@supabase/supabase-js`. O driver `pg` atende à carga administrativa. A validação local utiliza Vitest, PGlite e Playwright Core.

```mermaid
flowchart TD
    Equipe["Administrador ou vendedor"] --> App["Next.js no servidor"]
    App -->|Sessão| Auth["Supabase Auth"]
    App -->|Vendedor| Cotador["Cotador"]
    App -->|Cadastros| API["Data API com RLS"]
    Cotador -->|Negociação e catálogo| API
    Cotador -->|Simulação| Motor["calcularCotacao"]
    Cotador -->|Confirmação| Emitir["RPC emitir_cotacao"]
    API --> DB[("PostgreSQL")]
    Emitir -->|Transação| DB
    Cliente["Cliente com link"] --> Pagina["Proposta pública"]
    Pagina -->|Leitura por token| DB
```

O servidor lê a negociação e chama `catalogo_cotacao_versionado()` com a sessão do vendedor. A RPC devolve o catálogo e sua versão no mesmo snapshot. O motor recebe apenas os dados de cálculo, sem depender de rede, interface ou banco. Antes de emitir, o servidor relê o catálogo, recalcula e compara a assinatura comercial da prévia.

A RPC `emitir_cotacao` exige a versão da releitura e a confere sob bloqueio compartilhado na transação que grava a cotação e, quando há preço, a proposta. Um conflito desfaz a emissão e exige nova conferência. O contador técnico fica fora da assinatura, do retrato e da proposta pública.

Durante o cadastro do veículo, a rota protegida [`GET /api/fipe`](src/app/api/fipe/route.ts) consulta a API FIPE v2. A [importação administrativa](scripts/importar-catalogo.ts) usa uma conexão PostgreSQL com TLS, separada do fluxo web.

### Organização do repositório

| Caminho | Responsabilidade |
| --- | --- |
| [src/app](src/app) | Rotas, componentes, formulários, Server Actions e integração HTTP da FIPE. |
| [src/admin](src/admin) | Consultas e validações do painel administrativo. |
| [src/comercial](src/comercial) | Carteira, FIPE, orquestração da cotação e projeção pública da proposta. |
| [src/domain/cotacao](src/domain/cotacao) | Contratos, validação, classificação de veículos e cálculo dos planos. |
| [src/lib](src/lib) e [src/proxy.ts](src/proxy.ts) | Clientes Supabase, autorização por perfil e renovação da sessão. |
| [src/infra/catalogo](src/infra/catalogo) e [scripts](scripts) | Adaptador PostgreSQL e importação transacional. |
| [supabase](supabase) | Migrations SQL e verificações de emissão. |
| [tests](tests) | Testes unitários, integração, conferência e navegador. |
| [public/kartflux](public/kartflux) e [docs](docs) | Recursos vetoriais da marca e documentação técnica. |

## Como a cotação é calculada

O ponto de entrada é [`calcularCotacao(entrada, catalogo)`](src/domain/cotacao/index.ts). A data inicial do cotador é o dia corrente em Brasília. O vendedor pode escolher outra data para consultar vigências históricas. O servidor rejeita datas futuras em simulações e emissões. O banco também verifica a data em cada nova cotação, com ou sem preço.

1. **Base e regional.** A UF de circulação determina a regional, que deve ser atendida pela base do vendedor. O motor só dispensa a UF se a base atender uma única regional.
2. **Vigência.** Os dois extremos do período são inclusivos. Uma data final ausente indica vigência aberta. Entre tabelas válidas, prevalece o início mais recente.
3. **Veículo.** Para carros e motos, o motor normaliza marca e modelo, removendo acentos e caracteres não alfanuméricos e convertendo para maiúsculas. Na lista da tabela, a versão exata prevalece sobre a família de prefixo mais longo. Em empate, vale o menor valor de desempate da categoria. Caminhões seguem a categoria do tipo. O motor verifica o ano mínimo quando aplicável.
4. **Faixa e participação.** A faixa FIPE inclui os dois limites. A adesão específica da faixa prevalece sobre o padrão da tabela, inclusive quando vale zero. A participação pode ser fixa ou proporcional à FIPE em pontos-base. A faixa também determina a exigência de rastreador.
5. **Planos.** O tipo de veículo do plano deve coincidir com o da categoria. A comparação considera o atendimento regional, a mensalidade na faixa e a ordem de apresentação. Serviços, detalhes e preços dos adicionais vêm da composição regional. O motor rejeita adicionais incompatíveis no mesmo plano.
6. **Ajustes.** O cupom opcional de 5%, 10% ou 15% incide sobre a mensalidade original somada aos adicionais selecionados em cada plano. A adesão é negociada separadamente por plano. A mensalidade final não é editável diretamente.

Valores monetários são inteiros em centavos. O cálculo proporcional usa `BigInt` para o produto intermediário e arredonda meio centavo para cima. A validade termina sete dias após a data da cotação, incluindo o último dia em Brasília.

| Resultado | Consequência |
| --- | --- |
| `ok` | Permite emitir a cotação numerada e criar a proposta na mesma transação. |
| `fora_da_tabela` | Permite registrar a cotação com motivo e sem planos ou proposta. Abrange veículo sem cobertura, ano não coberto, ausência de faixa ou FIPE acima do teto. |
| `erro` | Interrompe a emissão e informa o problema, como base inexistente, vigência ausente ou adicionais conflitantes. |

## Persistência, histórico e acesso

O [modelo PostgreSQL](docs/modelagem-banco.md) separa o catálogo, a operação comercial e a auditoria da importação.

- **Catálogo.** Uma UF pertence a no máximo uma regional. Bases e planos podem atender várias regionais. A composição associa serviços e adicionais a cada par de plano e regional. As tabelas associam vigência, regional e lista de veículos. As faixas definem mensalidades por plano. Uma restrição de exclusão impede sobreposição na mesma tabela e categoria.
- **Carteira.** Chaves estrangeiras compostas mantêm cliente, veículo e negociação vinculados ao mesmo vendedor. A RPC `criar_negociacao` cria ou reutiliza cadastros e abre a negociação em uma transação.
- **Histórico.** Uma negociação pode ter várias cotações. Antes de emitir, o servidor relê os dados e recalcula. Uma mudança na versão da prévia exige nova conferência. A RPC `emitir_cotacao` grava um retrato JSONB com valores, serviços, condições e dados comerciais da emissão. Gatilhos impedem alteração, exclusão e truncamento das cotações. Uma correção exige nova emissão.
- **Proposta.** Cada cotação com preço gera uma proposta com identificador aleatório. Histórico e proposta leem o retrato, sem recalcular com o catálogo atual. A página pública omite e-mail e celular do cliente e apresenta o contato comercial do vendedor. Links inválidos, inexistentes, expirados ou revogados recebem HTTP 404.

O login usa e-mail e senha do Supabase Auth. O proxy renova a sessão por cookies. No servidor, `getUser()` valida a identidade e `public.perfis` fornece o papel e a situação ativa. As páginas e operações privadas verificam a autorização. O banco combina permissões SQL com políticas de segurança por linha (RLS).

O vendedor acessa a própria carteira. O administrador gerencia a configuração sob RLS. A aplicação usa clientes privilegiados isolados no servidor para emissão, leitura pública restrita e provisionamento de contas. O visitante não recebe acesso direto às tabelas. Trate o endereço da proposta como confidencial, pois sua posse permite a leitura enquanto estiver válido.

## Execução local

Use Node.js 24, npm e Git. Para o fluxo completo, utilize um projeto Supabase de desenvolvimento. Para executar apenas os testes unitários com dados fictícios, instale as dependências e execute `npm test`.

### 1. Instalar as dependências

Com acesso ao repositório, execute os comandos abaixo. No PowerShell, use `npm.cmd` e `npx.cmd` se a política local bloquear os scripts correspondentes.

```bash
git clone https://github.com/Luanlhp777/motor-cotacoes.git
cd motor-cotacoes
npm ci
```

### 2. Configurar a aplicação

Crie `.env.local` na raiz. Substitua cada marcador `<...>` pelo valor correspondente do mesmo projeto Supabase de desenvolvimento. Use uma chave publicável para a sessão e uma chave secreta para as operações privilegiadas do servidor.

```dotenv
NEXT_PUBLIC_SUPABASE_URL=<URL_DO_PROJETO>
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<CHAVE_PUBLICAVEL>
SUPABASE_SECRET_KEY=<CHAVE_SECRETA_DO_SERVIDOR>
APP_ORIGIN=http://localhost:3000
```

Somente as duas variáveis com prefixo `NEXT_PUBLIC_` são destinadas ao navegador. Mantenha a chave secreta no servidor. `APP_ORIGIN` define a origem dos links públicos, sem caminho, consulta ou fragmento. Se mudar a porta local, ajuste também a origem. Reinicie o servidor após alterar a configuração.

### 3. Preparar o banco de desenvolvimento

Em um projeto Supabase vazio, use o SQL Editor com o proprietário do esquema. Aplique cada arquivo completo uma única vez, na ordem abaixo, confirmando o sucesso antes de continuar. Em uma instalação já atualizada e carregada, pule a criação e a importação. Para atualizar uma versão antiga em uso, consulte a [transição em duas etapas](docs/kf-012.md#implantação-em-duas-etapas).

| Ordem | Migration | Finalidade |
| --- | --- | --- |
| 1 | [001_schema_inicial.sql](supabase/migrations/001_schema_inicial.sql) | Extensão `btree_gist`, esquema, tabelas, RLS, histórico imutável e emissão. |
| 2 | [002_criar_negociacao.sql](supabase/migrations/002_criar_negociacao.sql) | Criação transacional da negociação sob RLS. |
| 3 | [003_catalogo_emissao.sql](supabase/migrations/003_catalogo_emissao.sql) | Leitura do catálogo, conferência do veículo e proteção contra repetição do pedido. |
| 4 | [004_administracao.sql](supabase/migrations/004_administracao.sql) | Gravações administrativas transacionais e proteção dos administradores. |
| 5 | [005_integridade_comercial.sql](supabase/migrations/005_integridade_comercial.sql) | Permissões por coluna, validação cadastral e abertura em `novo_lead`. |
| 6 | [006_datas_e_planos.sql](supabase/migrations/006_datas_e_planos.sql) | Datas de cotação e compatibilidade de tipos entre planos e categorias. |
| 7 | [007_versionamento_catalogo.sql](supabase/migrations/007_versionamento_catalogo.sql) | Leitura versionada e conferência transacional do catálogo. |
| 8 | [008_exigir_versao_catalogo.sql](supabase/migrations/008_exigir_versao_catalogo.sql) | Versão obrigatória em toda emissão. |

O esquema pressupõe o Auth e os papéis do Supabase. Mantenha `cotacao_privado` fora dos esquemas expostos pela Data API. Consulte a [matriz de permissões](docs/modelagem-banco.md#segurança-e-compartilhamento).

### 4. Importar o catálogo oficial uma única vez

A carga inicial exige o arquivo autorizado `reference/dados.json`, distribuído separadamente. A pasta `reference/` e os arquivos `.env*` são ignorados pelo Git. Mantenha certificados e material oficial fora do versionamento.

1. Confira o destino e confirme que o catálogo e o funil estão vazios. A carga **grava dados**. Não a execute contra o ambiente já homologado.
2. Crie `.env.importacao.local` com a variável abaixo. Use a conexão PostgreSQL do proprietário de `cotacao_privado.importacoes`, direta ou pelo Session Pooler. Codifique caracteres reservados nas credenciais. A URL não admite parâmetros de consulta nem fragmentos.

   ```dotenv
   CATALOGO_IMPORT_DATABASE_URL=<URL_POSTGRESQL_DE_MANUTENCAO>
   ```

3. A URL deve incluir usuário, senha, host, porta e banco. Uma variável já definida no processo tem precedência sobre o arquivo. Confira o destino sem imprimir a URL. Para ensaiar a carga em memória, execute `npm run test:importacao`.
4. Para a carga efetiva, se a cadeia TLS exigir a autoridade certificadora do projeto, configure `NODE_EXTRA_CA_CERTS` **antes** de iniciar o Node.js. Execute os dois comandos na mesma sessão do PowerShell, ajustando o caminho fictício para o certificado local.

   ```powershell
   $env:NODE_EXTRA_CA_CERTS = 'C:\certificados\supabase-ca.crt'
   npm.cmd run importar:catalogo
   ```

   Se a autoridade já for confiável, execute apenas `npm run importar:catalogo`. Preserve a validação TLS. A chave da API não substitui o proprietário do banco.

5. Confira as contagens e os casos P01 a P10. A transação guarda o conteúdo lógico do documento em JSONB no esquema privado, popula as relações e as cinco etapas do funil, reconstrói o catálogo e valida os resultados antes do commit. Uma falha antes da confirmação desfaz a carga. O importador rejeita versões duplicadas e destinos ocupados.
6. Se a conexão cair durante o commit, verifique o registro privado antes de decidir sobre nova execução. Retire a credencial administrativa do ambiente de manutenção ao terminar. Consulte o [procedimento de carga e as contagens](docs/importacao-catalogo.md).

### 5. Provisionar o primeiro acesso

Mantenha desabilitados o cadastro público e o login anônimo no Auth. Crie a primeira conta por um procedimento administrativo confiável no Supabase Auth. Copie o UUID da conta e substitua o marcador abaixo no SQL Editor do banco de desenvolvimento.

```sql
insert into public.perfis (id, nome, papel, ativo)
values ('<UUID_DA_CONTA_AUTH>'::uuid, 'Administrador de desenvolvimento', 'administrador', true);
```

A conta e o perfil devem ter o mesmo identificador. A aplicação não armazena senhas em `perfis`. Depois do primeiro login, use **Painel administrativo → Usuários** para provisionar os demais acessos. Para um vendedor, selecione uma base e informe o WhatsApp comercial em formato internacional.

### 6. Iniciar o servidor

```bash
npm run dev
```

Abra [http://localhost:3000](http://localhost:3000) e entre com a conta provisionada. Para conferir a compilação de produção local, encerre o servidor de desenvolvimento e execute `npm run build` seguido de `npm start`. Mantenha `APP_ORIGIN` definida para gerar links públicos ao executar esse build fora da Vercel.

## Testes e validação

| Comando | Escopo |
| --- | --- |
| `npm test` | Suíte de `tests/unitarios` com dados sintéticos e simulações. |
| `npm run test:conferencia` | Casos oficiais e integração do catálogo pela RPC em PGlite. |
| `npm run test:importacao` | Carga em memória, duplicidade, falhas e rollback. |
| `npm run test:all` | Suíte Vitest completa, incluindo testes comerciais e administrativos. |
| `npm run test:concorrencia` | Ensaio separado com duas conexões independentes em PostgreSQL 17.12 local e descartável. |
| `npm run test:admin` | Navegador com serviços simulados para o painel administrativo. |
| `npm run test:proposta` | Navegador com serviços simulados para proposta e compartilhamento. |
| `npm run lint` | ESLint. |
| `npx tsc --noEmit` | Verificação de tipos. |
| `npm run build` | Compilação de produção. |
| `git diff --check` | Verificação de erros de espaços em branco nas diferenças rastreadas. |

A conferência, a importação e a suíte completa exigem `reference/dados.json`. Os testes de importação usam PGlite descartável. Eles não executam o comando de carga administrativa.

Os testes de navegador são separados do Vitest. Usam Edge instalado por padrão e aceitam `BROWSER_CHANNEL` para outro canal instalado. Encerre `next dev` e execute as suítes de navegador uma por vez, antes da geração de tipos e do build.

Para o [ensaio de concorrência](docs/kf-012.md#ensaio-descartável), use uma cópia isolada sem arquivos de ambiente, com `reference/dados.json` e os binários do PostgreSQL 17.12, incluindo `initdb`, `postgres`, `pg_ctl` e a extensão `btree_gist`. Para indicar o diretório dos binários, execute `npm run test:concorrencia -- "<diretório-bin>"`. O ensaio cria seu próprio banco em `127.0.0.1`.

Consulte os [resultados locais e a homologação manual em produção](docs/implantacao.md) para distinguir o alcance de cada verificação.

## Limitações e possíveis evoluções

- **Concorrência.** A versão é global. Uma alteração em outra regional pode exigir nova conferência. Se isso se tornar frequente, vale medir os conflitos antes de mudar a granularidade do controle.
- **Reenvio.** O índice único protege a mesma negociação e pedido. Outra prévia pode gerar novo pedido. Em caso de resposta incerta, consulte o histórico antes de repetir. Uma evolução seria recuperar o resultado do pedido anterior.
- **FIPE.** O provedor externo pode ficar indisponível ou limitar requisições. Há preenchimento manual. Para zero-quilômetro, o código especial `32000` não é gravado como ano-modelo. Se o provedor não retornar um ano real, o vendedor deve informá-lo.
- **Contas.** Criar uma conta no Auth e vinculá-la ao perfil são operações distintas. Se o vínculo não for confirmado, confira ambos os registros antes de tentar novamente. Sem perfil ativo, a área interna permanece bloqueada.
- **Privacidade dos links.** A revogação impede novas consultas, mas não apaga cópias já obtidas. A retenção de URLs em logs da infraestrutura requer verificação própria.

## Documentação técnica

[Autenticação](docs/autenticacao.md) · [Área comercial e FIPE](docs/area-comercial.md) · [Cotador e histórico](docs/cotador.md) · [Proposta pública](docs/proposta-publica.md) · [Administração](docs/administracao.md) · [Banco de dados](docs/modelagem-banco.md) · [Importação](docs/importacao-catalogo.md) · [Identidade visual](docs/identidade-visual.md) · [Implantação](docs/implantacao.md)
