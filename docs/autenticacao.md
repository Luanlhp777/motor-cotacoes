# Autenticação do Motor de Cotações

A aplicação usa Next.js 16 com App Router, `@supabase/ssr` 0.12.7 e `@supabase/supabase-js` 2.120.1. A integração segue os guias de [SSR do Supabase](https://supabase.com/docs/guides/auth/server-side/creating-a-client), [autenticação do Next.js](https://nextjs.org/docs/app/guides/authentication) e [Proxy](https://nextjs.org/docs/app/api-reference/file-conventions/proxy).

## Fluxo de acesso

1. Em `/login`, o formulário envia e-mail e senha por uma Server Action. A validação remove espaços externos do e-mail e preserva a senha como digitada. O cliente recebe mensagens em português. Falhas de credenciais não distinguem contas existentes e inexistentes.
2. O Supabase Auth valida a senha. O servidor confirma a identidade com [getUser](https://supabase.com/docs/reference/javascript/auth-getuser) e recusa uma identidade anônima. A aplicação não usa `getSession()` para conceder acesso.
3. A consulta a `public.perfis` filtra pelo ID confirmado, usando a sessão do próprio usuário sob RLS. Ela traz nome, identificador, papel, situação, base e WhatsApp comercial. O servidor exige um perfil ativo e o mesmo identificador. Vendedores precisam de base e WhatsApp. Administradores podem não ter esses campos.
4. Uma sessão recém-criada sem autorização é encerrada localmente. Quem perdeu o acesso durante uma sessão não vê o perfil e pode sair. A página privada `/` exige uma nova verificação no servidor. Uma sessão autorizada em `/login` redireciona para `/`.
5. A ação de saída usa [signOut com escopo local](https://supabase.com/docs/reference/javascript/auth-signout), preservando sessões em outros dispositivos. Em caso de falha, a interface informa que não foi possível sair.

## Arquivos e responsabilidades

| Arquivo | Responsabilidade |
|---|---|
| `src/lib/supabase/config.ts` | Lê a URL pública e a chave publicável da aplicação. |
| `src/lib/supabase/cookies.ts` | Define os atributos de sessão usados pelo navegador, pelo servidor e pelo proxy. |
| `src/lib/supabase/browser.ts` | Fábrica do cliente SSR para uso no navegador. O login atual passa pelo servidor. |
| `src/lib/supabase/server.ts` | Cliente por requisição com cookies do Next.js. Apenas ações e outros contextos de escrita devem solicitar o modo de escrita. |
| `src/proxy.ts` | Chama `getClaims()`, propaga cookies renovados à requisição e à resposta e impede cache compartilhado. |
| `src/lib/auth/acesso.ts` | Camada exclusiva do servidor que verifica a identidade, carrega o perfil e aplica as regras de acesso. |
| `src/app/auth-actions.ts` | Ações de entrada e saída. |
| `src/app/login/page.tsx` e `src/app/login/formulario.tsx` | Rota de entrada e formulário com controle de visibilidade da senha e indicação de envio. |
| `src/app/page.tsx` e `src/app/botao-sair.tsx` | Perfil autenticado e encerramento de sessão. |
| `src/app/layout.tsx`, `src/app/globals.css`, `src/app/marca.tsx`, `src/app/icon.svg` e `public/estrada.svg` | Metadados, idioma, estilos e identidade visual. |
| `tests/unitarios/auth.test.ts`, `tests/unitarios/proxy.test.ts` e `tests/unitarios/cookies.test.ts` | Testes de identidade, permissões, ações, serialização, renovação, fragmentação, logout e cache. |

## Cookies de sessão

Os três clientes recebem `cookieOptions` de `opcoesCookiesSessao()`. A decisão usa o ambiente de execução e compilação do Next.js, sem depender de cabeçalhos enviados pelo navegador.

| Atributo | Desenvolvimento local | Produção |
|---|---|---|
| `Secure` | Ausente, para permitir HTTP local | Presente, exige HTTPS |
| `SameSite` | `Lax` | `Lax` |
| `Path` | `/` | `/` |
| `HttpOnly` | Ausente | Ausente |

Publicar a aplicação em HTTPS. Um build de produção mantém `Secure` mesmo se o processo estiver atrás de um proxy que termina o TLS. Não há opção de downgrade por requisição.

O cliente de navegador do Supabase SSR precisa ler o cookie para manter e renovar a sessão. Forçar `HttpOnly` impediria essa leitura. A decisão segue o [guia avançado do Supabase SSR](https://supabase.com/docs/guides/auth/server-side/advanced-guide). Como scripts da mesma origem podem ler a sessão, é necessário prevenir XSS e evitar scripts não confiáveis. `Secure` protege o transporte e não impede o acesso por JavaScript.

O SDK mantém o controle de nomes, codificação, fragmentos e duração. O servidor repassa as opções de cada gravação e respeita `Max-Age=0` na remoção. Durante uma renovação, o proxy atualiza a requisição, remove partes obsoletas e devolve os cookies de expiração ao navegador. Ele acumula os cabeçalhos de proteção mesmo quando o SDK só os envia no primeiro lote. Preserva `Cache-Control`, `Pragma` e `Expires` do SDK e usa `private, no-store` se não receber `Cache-Control`.

## Proteção de novas operações

Chamar o verificador adequado **dentro de cada página privada, Server Action ou Route Handler**, antes de ler ou modificar dados. Usar o perfil devolvido pelo servidor como fonte do ID, do papel e da base. Não aceitar esses dados do formulário para autorizar uma operação.

| Função | Acesso exigido |
|---|---|
| `exigirUsuario()` | Identidade verificada com perfil ativo de um dos dois papéis. |
| `exigirAdministrador()` | Perfil ativo com papel administrador. |
| `exigirVendedor()` | Perfil ativo com papel vendedor, base e contato comercial. |

As funções lançam `ErroAcesso`. Em um futuro endpoint, mapear `status` para HTTP 401 quando a identidade não for válida, 403 quando o perfil não permitir a operação e 503 quando o serviço de verificação estiver indisponível. Para registros comerciais, verificar também a titularidade do recurso e manter RLS. O proxy cuida da sessão e as verificações de autorização continuam obrigatórias mesmo quando a rota estiver fora do matcher.

## Configuração e limites

Manter a configuração pública em `.env.local`, fora do Git. O código usa apenas a URL e a chave publicável. A conexão de importação, credenciais administrativas e chaves secretas não participam da autenticação. Não registrar senhas, cookies ou tokens em logs.

O administrador provisiona as contas e vincula os perfis. Um usuário sem perfil ativo não obtém acesso à área privada.

## Validação manual no Supabase real

O responsável pelo projeto realizou as verificações abaixo e confirmou os resultados com duas contas de demonstração.

| Verificação manual | Resultado confirmado |
|---|---|
| Configuração do Supabase Auth | Cadastro público e acesso anônimo desativados. |
| Contas e perfis | Uma conta de administrador e uma de vendedor provisionadas, ambas vinculadas aos respectivos registros em `public.perfis`. |
| Base comercial | Vendedor associado à base `ligados-internos`. |
| Login | Administrador e vendedor entraram com sucesso. |
| Consulta sob RLS | A leitura dos perfis e da base comercial funcionou com as sessões autenticadas. |
| Desativação durante uma sessão existente | O vendedor perdeu o acesso à área privada. |
| Reativação | O vendedor recuperou o acesso. |
| Logout e proteção de rota | A saída funcionou e a rota privada bloqueou o acesso sem sessão. |
| Credenciais inválidas | A tentativa de login foi rejeitada. |

## Testes automatizados e verificações locais

| Verificação | Resultado |
|---|---|
| `npm.cmd run test:all` | 89/89 em seis arquivos. Passaram 41 testes de domínio, 10 de conferência, 7 de importação em memória e 31 de autenticação, cookies e proxy. |
| `npm.cmd run lint` | Aprovado sem avisos. |
| `npx.cmd tsc --noEmit` | Aprovado sem erros. |
| `npm.cmd run build` | Build de produção aprovado. O Next.js reconheceu as rotas dinâmicas `/` e `/login` e o proxy. |

Os 22 testes de autenticação e autorização e os três testes isolados de proxy usam dependências simuladas. Outros seis testes exercitam a serialização do SDK instalado em desenvolvimento e produção com transporte HTTP simulado. Verificam login, renovação e remoção de cookies fragmentados sem contato com o Supabase. Rodar `npm.cmd test` para executar os testes unitários. A suíte de conferência usa o arquivo oficial local. Os testes de importação têm preparação própria com PGlite descartável, descrita no [guia da carga](importacao-catalogo.md).

### Interface com provedor simulado

No Edge, com o Next.js e um provedor HTTP simulado em loopback, foram conferidos o layout em 320, 360 e 1366 px, campos inválidos, exibição e ocultação da senha, rejeição de credenciais, ausência de perfil, inatividade, entrada, leitura do perfil, recarga com sessão, redirecionamento e logout.

## Validações pendentes

- Confirmar a renovação de uma sessão real após a expiração do token de acesso.
- Validar no domínio HTTPS publicado os atributos dos cookies e seu comportamento durante login, renovação e logout.
