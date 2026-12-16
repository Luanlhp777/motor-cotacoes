# Proposta comercial pública

Implementada sobre `f2acec4` conforme a página 06 do manual e as regras do playbook. A estrutura de `propostas` e `cotacoes` já guarda o token e o retrato necessários. A implementação não exige migration nem concede leitura ao papel `anon`.

## Uso

1. Na conta de vendedor, acessar **Cotações** e abrir uma cotação da própria carteira. Para uma proposta disponível, o detalhe oferece **Abrir proposta**, **Copiar link** e **Compartilhar pelo WhatsApp**. Se a cópia falhar, o vendedor pode abrir a proposta e copiar o endereço manualmente.
2. O compartilhamento abre o WhatsApp com o link absoluto e o número da proposta. A escolha do destinatário e a confirmação do envio ficam com o vendedor. A criação, a cópia ou a abertura do link não comprovam envio, entrega ou leitura de uma mensagem. Nenhuma dessas operações altera o funil ou cria métricas de entrega.
3. O cliente pode abrir o endereço em uma janela anônima. A página destaca o plano escolhido, quando houver. Cada plano apresenta sua mensalidade e adesão finais, o desconto aplicado, os adicionais selecionados e os serviços com os detalhes registrados. A lista pode ser expandida quando houver mais de cinco serviços.
4. **Conversar pelo WhatsApp** abre uma conversa com o número comercial registrado na emissão. A mensagem sugerida identifica a proposta pelo número e omite o token.

## Configuração no servidor

A consulta pública usa `NEXT_PUBLIC_SUPABASE_URL` e a `SUPABASE_SECRET_KEY` já configurada no servidor. A chave privilegiada não deve ser publicada nem receber prefixo público. O módulo [proposta.ts](../src/comercial/proposta.ts) usa `server-only` e um cliente dedicado sem cookies, persistência, renovação ou recuperação de sessão por URL. A consulta é somente de leitura.

Para definir a origem canônica, configurar `APP_ORIGIN` no servidor com o endereço HTTPS do site, sem caminho, credenciais, consulta ou fragmento. Em desenvolvimento local é permitido HTTP em localhost ou loopback. O servidor ignora os cabeçalhos Host e X-Forwarded-Host ao construir o link.

A ordem de escolha é a seguinte.

1. `APP_ORIGIN`, quando definida. Usar essa opção para domínio próprio e para executar um build de produção localmente, por exemplo `http://localhost:3000`.
2. Na Vercel em produção, `VERCEL_PROJECT_PRODUCTION_URL` ou `VERCEL_URL`. Nos demais ambientes da Vercel, `VERCEL_URL`.
3. Em desenvolvimento, `http://localhost` com a porta de `PORT` ou 3000.

Uma origem inválida ou ausente em produção oculta as ações. Antes de compartilhar, confirmar que o endereço escolhido é público, inclusive quando uma implantação de prévia exigir autenticação da hospedagem.

## Limites de acesso e dados

- O [detalhe privado](../src/app/cotacoes/[id]/page.tsx) verifica a identidade com `contexto()`, exige vendedor ativo e filtra a cotação pelo vendedor autenticado. Para obter o token usa a sessão sob RLS, filtrando a negociação indiretamente pela cotação e exigindo a mesma titularidade, status `ok` e ausência de revogação. Uma cotação fora da tabela não gera ações.
- Somente GET e HEAD em `/proposta/[token]` recebem a nova exceção de sessão no proxy. A [página](../src/app/proposta/[token]/page.tsx) é dinâmica. A checagem do token ocorre no servidor mesmo sem o proxy. As verificações privadas continuam junto aos dados e ações.
- O token precisa ser UUID v4 antes da consulta. Uma única leitura filtra o token exato e faz uma junção interna com a cotação vinculada. O servidor verifica os estados da proposta, da cotação e do retrato, a ausência de revogação e a igualdade das datas de validade. Aceita o último dia inteiro em `America/Sao_Paulo`. A partir da meia-noite seguinte, uma nova requisição recebe a mesma resposta genérica de indisponibilidade de um token inválido, inexistente ou revogado.
- A [projeção de campos JSONB no PostgREST](https://docs.postgrest.org/en/stable/references/api/tables_views.html) seleciona os dados da apresentação. O servidor reduz os planos a uma lista explícita de campos, elimina adicionais não selecionados e não repassa o retrato original. A página não consulta cadastros atuais nem recalcula preços. Não exibe a placa, contatos do cliente, IDs internos, pedido de emissão ou catálogo.
- O proxy envia `Cache-Control: private, no-store, max-age=0`, `X-Robots-Tag`, `Referrer-Policy: no-referrer` e proíbe a incorporação em frames. A página também define metadados de privacidade. Links externos usam `noopener noreferrer`. A consulta ao Supabase desativa cache.
- Quem possuir o endereço poderá consultar a proposta enquanto estiver disponível. O token faz parte da URL. Não publicar links reais em capturas, tickets ou documentação. A configuração do Next.js omite o caminho das propostas nos logs de entrada do desenvolvimento. Conferir separadamente a retenção e a ocultação de URLs em logs da hospedagem, do proxy e da Data API. A revogação impede novas consultas, mas não remove cópias já obtidas.

## Validação manual com o Supabase real

Após a revisão externa, a equipe do projeto confirmou os seguintes resultados na aplicação conectada ao Supabase real.

| Verificação | Resultado observado |
| --- | --- |
| Histórico e acesso público | O vendedor abriu a proposta nº 1 pelo histórico e copiou o link público. A proposta abriu em janela anônima sem exigir autenticação. |
| Dados da emissão | A página consultou os dados gravados no Supabase e preservou os valores, os serviços, o adicional de vidros e a adesão negociada da [cotação nº 1](cotador.md#validação-manual-no-supabase-real). |
| Apresentação | O layout se adaptou à simulação de tela de celular. Foi possível expandir e recolher a lista de coberturas. |
| Token inválido | A aplicação informou que a proposta estava indisponível. |
| Cotação nº 2 | O histórico não exibiu ações de compartilhamento para a cotação fora da tabela. |

A equipe também conferiu localmente o endereço de compartilhamento da proposta e o link de contato do vendedor. Nenhuma mensagem real foi enviada pelo WhatsApp.

## Testes automatizados locais

- `npm.cmd run test:all` passou em 212 testes, incluindo 184 anteriores e 28 novos. Os testes de proposta simulam os serviços e o relógio, inclusive os instantes imediatamente anterior e posterior à virada de dia de Brasília.
- `npm.cmd run test:proposta` executa [a verificação no navegador](../tests/navegador/proposta.mjs) com `playwright-core`, Edge instalado e servidor local. É possível definir `BROWSER_CHANNEL` para outro canal instalado. Executar sem outro Next em modo de desenvolvimento na mesma pasta. Para capturas opcionais com dados fictícios, apontar `PROPOSTA_CAPTURAS` para um diretório temporário fora do repositório.
- O teste de navegador usa dados fictícios, simula autenticação e Data API e bloqueia navegações externas. Verifica o HTML, os cabeçalhos, as respostas indisponíveis, a proteção do detalhe privado, os dois resultados da cópia, os destinos de WhatsApp e a disposição dos planos em 320, 360 e 1280 px. Nenhuma mensagem real é enviada.
- Os testes automatizados de expiração e revogação usaram dados simulados. A suíte local não acessa o Supabase remoto.

## Validações pendentes no ambiente real

- Conferir a expiração no fim do último dia de validade em Brasília.
- Confirmar o bloqueio de uma proposta revogada.
- Validar o acesso pelo domínio publicado com HTTPS.
- Conferir a apresentação e a interação em dispositivos físicos.
- Testar o compartilhamento externo pelo WhatsApp e a abertura do link pelo destinatário.
- Verificar a retenção e a ocultação dos tokens nos logs da hospedagem.
