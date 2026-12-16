# Implantação e homologação do KartFlux

| Referência | Registro |
| --- | --- |
| Aplicação em produção | [kartflux.vercel.app](https://kartflux.vercel.app) |
| Hospedagem | Vercel |
| Código-fonte | [Luanlhp777/motor-cotacoes](https://github.com/Luanlhp777/motor-cotacoes) no GitHub |
| Commit de referência da implantação | [`5d764b2` — identidade visual KartFlux](https://github.com/Luanlhp777/motor-cotacoes/commit/5d764b2f66082fefe9af9e4bf14a8290676d3899) |
| Autenticação e persistência | Supabase Auth e PostgreSQL |
| Homologação funcional | 16/12/2026 |

## Integração dos ambientes

O GitHub mantém o código da aplicação Next.js hospedada na Vercel. A versão de referência está na branch `main`. O servidor atende as páginas, as Server Actions e a rota de consulta FIPE. O Supabase fornece a identidade da sessão, os perfis, o catálogo relacional e os registros comerciais.

A equipe aplicou as [migrations 001 a 004](../supabase/migrations) no Supabase e realizou a [carga inicial do catálogo](importacao-catalogo.md) em um procedimento administrativo separado. O comando `npm run build` compila a aplicação. Ele não aplica migrations nem importa o catálogo. Uma nova implantação da aplicação não exige repetir a carga.

A equipe utiliza o mesmo sistema para os perfis de administrador e vendedor. O servidor verifica o perfil ativo e o papel em cada operação protegida. A página pública usa o identificador do link para localizar a proposta e exibe os dados autorizados do retrato imutável, sem depender da sessão do vendedor.

## Configuração da aplicação

A tabela descreve o contrato de configuração do código de referência. Os valores privados e o conteúdo do painel da Vercel ficam fora deste registro.

| Variável | Escopo e finalidade |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Endereço do projeto Supabase utilizado pelos clientes de navegador e servidor. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Chave publicável dos clientes de sessão. As operações autenticadas continuam sujeitas às permissões SQL e à RLS. |
| `SUPABASE_SECRET_KEY` | Exclusiva do servidor. Usada em clientes isolados para emissão, consulta pública restrita da proposta e provisionamento administrativo de contas. Nunca recebe prefixo `NEXT_PUBLIC_`. |
| `APP_ORIGIN` | Origem canônica opcional para os links compartilhados. Para o domínio homologado, a origem é `https://kartflux.vercel.app`, sem caminho, consulta ou fragmento. |

A [função de origem pública](../src/comercial/proposta.ts) prioriza `APP_ORIGIN`. Quando `VERCEL_ENV` indica produção e não há origem explícita, ela usa `VERCEL_PROJECT_PRODUCTION_URL` ou, na ausência desta, `VERCEL_URL`. Em outras implantações da Vercel, a alternativa é `VERCEL_URL`. O código monta o endereço com HTTPS e não usa os cabeçalhos de host do visitante para gerar o link. Uma origem ausente ou inválida em produção impede a apresentação das ações de compartilhamento.

Mantenha a conexão PostgreSQL `CATALOGO_IMPORT_DATABASE_URL` e os certificados de manutenção fora da configuração da aplicação web. Eles pertencem ao procedimento de carga. Não publique arquivos de ambiente, dados de referência, credenciais ou endereços reais de propostas em relatórios, capturas ou logs.

## Homologação manual em produção

A equipe relatou a aprovação dos seguintes cenários em **16/12/2026**, na aplicação publicada. A janela anônima do navegador permite verificar o comportamento sem uma sessão anterior e não requer habilitar usuários anônimos no Supabase Auth.

| Cenário | Resultado observado |
| --- | --- |
| Primeiro acesso | A equipe acessou a aplicação em janela anônima. |
| Autenticação | Administrador e vendedor conseguiram entrar com suas respectivas contas. |
| Navegação | A equipe percorreu os módulos administrativos e comerciais com os perfis correspondentes. |
| Consulta FIPE | A consulta retornou dados para preenchimento automático do veículo. |
| Simulação | O vendedor simulou uma cotação com cupom, adicional e negociação da adesão. |
| Emissão | O sistema emitiu a cotação nº 3. |
| Proposta após logout | A proposta pública permaneceu acessível pelo link após o encerramento da sessão. |
| Área protegida | O acesso sem sessão redirecionou para o login. |
| Link inválido | A aplicação exibiu a página de proposta indisponível para um token inválido. |
| Celular físico | A equipe acessou e navegou na aplicação com ambos os perfis. |

## Rotação preventiva da chave secreta

A equipe criou uma nova chave secreta no Supabase, atualizou os ambientes local e de produção e concluiu uma nova implantação na Vercel. Em seguida, revogou a chave anterior e confirmou novamente o acesso à proposta pública. O registro descreve o procedimento manual sem armazenar os valores das chaves.

## Verificações automatizadas locais anteriores

A suíte Vitest registrou **256 testes aprovados em 15 arquivos** no ambiente local. As suítes de navegador `npm run test:admin` e `npm run test:proposta` passaram separadamente com serviços simulados. Os testes de integração usaram bancos PGlite descartáveis. Os [comandos de reprodução](../README.md#testes-e-validação) estão no README.

A contagem de 256 refere-se exclusivamente ao Vitest local. A homologação em produção foi manual. Os testes automatizados não foram executados contra o banco de produção.

## Limites da homologação

Os registros das etapas anteriores descrevem o estado das verificações na época de cada entrega. A homologação acima confirma o acesso pelo domínio publicado e o uso em celular físico. Ela não atesta uma auditoria dos atributos dos cookies, a renovação de uma sessão real expirada, a expiração e revogação de links reais, a entrega de mensagens pelo WhatsApp ou a política de retenção de URLs nos logs da hospedagem.

Também permanece a necessidade de testar alterações simultâneas do catálogo e emissão com conexões PostgreSQL independentes. A [análise de concorrência](administracao.md#emissão-e-concorrência) descreve a janela entre a leitura final e a gravação e uma possível evolução.
