# Cotador e histórico

Implementação sobre `2b7c562`, seguindo o manual, as seções 4 a 8 do playbook, o [motor](../src/domain/cotacao/index.ts) e a [modelagem](modelagem-banco.md). A revisão externa foi concluída e a [migration 003](../supabase/migrations/003_catalogo_emissao.sql) foi aplicada manualmente no SQL Editor do Supabase.

## Como usar

1. Entrar como vendedor e abrir uma negociação da própria carteira. Selecionar **Cotar**.
2. Conferir o cliente e o veículo. A data inicial é o dia de Brasília. Para consultar uma vigência passada, escolher outra data e usar **Recalcular**. A validade usa a data da cotação, inclusive se já tiver passado. A data e hora da emissão são as do banco.
3. Comparar mensalidade, adesão, participação, rastreador e coberturas. Escolher um plano é opcional. Marcar adicionais por plano, selecionar um cupom de 5%, 10% ou 15% e informar a adesão combinada em reais. Campo vazio mantém a adesão original. Zero é uma negociação válida. A mensalidade é somente leitura.
4. Usar **Atualizar prévia** após alterar os campos. Corrigir eventuais conflitos. Confirmar os valores e escolher **Emitir cotação**. Para veículo sem preço, conferir o motivo e escolher **Registrar fora da tabela**.
5. A confirmação abre a cotação gravada. Acessar **Cotações** para ver o histórico da carteira ou **Ver cotações desta negociação** para filtrar. A movimentação da negociação no funil continua manual.

## Dados e segurança

- A página `/negociacoes/[id]/cotar` e a ação `processar` exigem vendedor ativo por meio de `contexto()` e `exigirVendedor()`. A consulta de detalhe filtra o vendedor da sessão e usa as políticas RLS. A base vem do perfil. Os campos do veículo vêm do banco.
- A RPC SQL `public.catalogo_cotacao()` usa `STABLE`, `SECURITY INVOKER` e caminho de busca vazio. O papel `authenticated` recebe execução. O perfil precisa estar ativo para obter o resultado. Perfil ausente ou inativo recebe nulo. O servidor interrompe a operação nesse caso. Os papéis `anon` e `service_role` não têm execução.
- A consulta da 003 reproduz a consulta única de [postgres.ts](../src/infra/catalogo/postgres.ts), com as mesmas ordenações e composições. O teste de integração compara os dois resultados completos para detectar divergências. Em futuras alterações, atualizar as duas consultas e repetir a conferência. Nenhuma leitura de `cotacao_privado.importacoes` participa do cotador.
- A aplicação chama a RPC com a sessão no servidor. A interface recebe o resultado calculado, os dados comerciais necessários e os identificadores da prévia. O catálogo integral fica fora das respostas da aplicação. Como a RPC é concedida a `authenticated`, usuários ativos também podem consultá-la diretamente pela Data API com sua própria sessão, sob as permissões de catálogo da 001.
- [cotador.ts](../src/comercial/cotador.ts) lê do formulário apenas data, escolha, cupom, IDs de adicionais, adesões e controles da confirmação. Converte adesões para centavos inteiros. Somente `calcularCotacao()` aplica as regras. Mensalidades, participação, vendedor, base, FIPE, status e retrato enviados pelo navegador não determinam a emissão.
- [emissao.ts](../src/lib/supabase/emissao.ts) usa `server-only` e um cliente isolado sem cookies da sessão, persistência, renovação ou detecção de sessão em URL. A [chave secreta do Supabase](https://supabase.com/docs/guides/getting-started/api-keys) deve estar somente no ambiente do servidor como `SUPABASE_SECRET_KEY`. A aplicação continua usando a URL e a chave publicável existentes para autenticação e leituras. Sem a chave secreta o servidor permite simular e bloqueia a gravação. Nenhuma conexão de importação é usada pela aplicação.

## Confirmação e concorrência

Cada prévia recebe um UUID de pedido e uma versão SHA-256 sobre pedido, negociação, vendedor, dados de origem, resultado e catálogo. A versão serve para comparar estados. A autorização continua baseada na identidade verificada, RLS e validações da RPC. Ao emitir, a ação repete a leitura e o cálculo. Se a versão mudar, exibe a nova prévia para confirmação. Uma mudança de catálogo sem efeito no preço também pode pedir nova conferência. Um erro de cálculo impede a chamada de emissão.

`public.emitir_cotacao` mantém a assinatura e os privilégios da 001. A RPC bloqueia a negociação, o cliente e o perfil. O gatilho da 003 lê o veículo e a base com `FOR SHARE`, confere os dados persistidos e os campos de origem da aplicação e rejeita divergências com `P3001`. O bloqueio dura até o fim da transação. A conferência de origem inclui os IDs do veículo e cliente, nomes comerciais e WhatsApp do vendedor. O gatilho retira `_origem` antes de gravar.

A [007](../supabase/migrations/007_versionamento_catalogo.sql) acrescenta a leitura `catalogo_cotacao_versionado()`. O servidor lê o catálogo e seu contador no mesmo snapshot. Na confirmação, envia o contador da última leitura à única RPC de emissão, separado do SHA-256 comercial. A verificação final protege a transação até o commit. A [008](../supabase/migrations/008_exigir_versao_catalogo.sql) encerra o período de compatibilidade. Consultar o [procedimento de implantação e reversão](kf-012.md).

| Resultado | Efeito |
| --- | --- |
| `ok` | Cotação numerada e proposta com token na mesma transação. Uma falha na proposta reverte as duas gravações. A ação de emissão retorna somente o ID da cotação para o redirecionamento. |
| `fora_da_tabela` | Cotação numerada com motivo, sem planos nem proposta. |
| `erro` | Mensagem de validação, sem emissão. |

A interface impede reenvio enquanto processa a solicitação. O índice único por negociação e pedido bloqueia repetições da mesma prévia, inclusive simultâneas. A repetição não recupera automaticamente a resposta original. Novos cálculos ou abas independentes podem criar outro pedido. Chamadas antigas sem pedido não participam do índice parcial. Se a conexão falhar após a gravação, conferir o histórico antes de recalcular. Sequências podem apresentar lacunas.

## Histórico e validação

`/cotacoes` projeta os campos da lista diretamente do JSONB com paginação de 20 registros. `/cotacoes/[id]` apresenta o retrato imutável, incluindo nomes, WhatsApp comercial, veículo, planos, serviços e valores da época. A sessão e a carteira são verificadas nas duas páginas. Cadastros ou tabelas atuais não alimentam o conteúdo histórico. A etapa de [proposta pública](proposta-publica.md) acrescenta ao detalhe as ações de abrir, copiar e compartilhar links válidos.

Em ambiente local, executar `npm.cmd run test:all`, `npm.cmd run lint`, `npx.cmd tsc --noEmit` e `npm.cmd run build`. A conferência requer os arquivos de referência locais. O teste de integração monta as migrations em PGlite descartável e usa o arquivo oficial somente para a carga em memória e os casos P01 a P10. A suíte SQL usa registros fictícios e simula falha no segundo insert. Os testes das ações usam clientes simulados e valores de teste sem credenciais reais.

### Resultados locais

- Vitest aprovou 184 testes em 12 arquivos, incluindo os 149 anteriores, 20 testes do cotador e 15 de integração com PGlite. P01 a P10 passaram individualmente com o catálogo retornado pela nova RPC. ESLint, TypeScript e build de produção passaram.
- PGlite confirmou a rejeição do veículo alterado antes da gravação, a proteção contra repetição do pedido, a atomicidade da proposta, o isolamento entre vendedores e a preservação dos valores e serviços. As alterações foram simuladas em sequência, sem duas conexões concorrentes.
- No Edge com serviços simulados, o cotador e o detalhe da emissão foram conferidos em 320, 360 e 1280 px. A mudança do catálogo exigiu nova confirmação. Depois da emissão, outra mudança de serviço não alterou a cobertura exibida e a tela histórica não consultou o catálogo. O fluxo fora da tabela também foi exercitado. Essas verificações são complementares ao Vitest.

### Validação manual no Supabase real

O responsável pelo projeto confirmou a conferência das permissões das RPCs, dos gatilhos e do índice único após a aplicação da 003. A variável `SUPABASE_SECRET_KEY` foi configurada no `.env.local` para uso exclusivo do servidor. A exclusão do arquivo pelo Git foi confirmada.

No caso P01, o cotador usou o catálogo real e apresentou adesão de R$ 249,99 e participação de R$ 5.448,03. O cupom de 10% foi aplicado aos dois planos. Somente o Principal recebeu o adicional de vidros.

| Plano | Mensalidade original | Adicional de vidros | Cupom |
| --- | ---: | ---: | ---: |
| Essencial | R$ 275,05 | Sem adicional | 10% |
| Principal | R$ 329,05 | R$ 60,00 | 10% |

**Cotação nº 1.** A adesão foi negociada em R$ 149,90. A mensalidade final do Principal ficou em R$ 350,15, com o desconto aplicado após a soma do adicional. A conferência no PostgreSQL confirmou a emissão e a proposta vinculada.

Para verificar a imutabilidade, o responsável alterou temporariamente a FIPE do cadastro para R$ 79.000,00. O histórico preservou o retrato da cotação nº 1. O valor original do cadastro foi restaurado após o teste.

**Cotação nº 2.** Com FIPE fictícia de R$ 1.000.000,00, o cotador registrou `fora_da_tabela` pelo motivo `acima_do_teto`, com zero planos e nenhuma proposta vinculada. O responsável conferiu o histórico e a persistência das duas cotações no Supabase.

### Validações pendentes

- Repetir o ensaio local de concorrência após mudanças no catálogo ou na emissão.
- Verificar o isolamento entre vendedores no ambiente real.
- Validar o fluxo no domínio publicado com HTTPS.
