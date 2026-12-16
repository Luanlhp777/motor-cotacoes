# KartFlux

**Tecnologia que acelera negócios.**

KartFlux é a identidade fictícia deste projeto demonstrativo de cotações veiculares e gestão comercial. O nome identifica a plataforma. A proposta pública explicita o caráter demonstrativo no rodapé. A marca não representa uma empresa de proteção veicular e não reivindica registro.

## Paleta Electric Blue

As propriedades em `src/app/globals.css` são a referência visual da aplicação. Os SVGs independentes reproduzem os valores para funcionarem também fora do navegador.

| Cor | Valor | Propriedade | Aplicação |
| --- | --- | --- | --- |
| Midnight | `#0B1120` | `--meia-noite` | Texto principal, fundos escuros e haste sobre fundo claro |
| Royal Blue | `#2563EB` | `--azul` | Ações primárias, seleção e diagonal sobre fundo claro |
| Electric Blue | `#438BFF` | `--eletrico` | Destaques e diagonal sobre fundo escuro, contorno de foco |
| Ice White | `#F8FAFC` | `--gelo` | Fundo da aplicação e haste sobre fundo escuro |

As superfícies usam branco, com bordas frias e sombra discreta. Azul escuro reforça a leitura de links em fundos claros. Para texto pequeno, use branco sobre Royal Blue ou Midnight sobre Ice White. Reserve Electric Blue para fundos escuros e elementos gráficos. Verde indica sucesso, âmbar indica atenção e vermelho indica erro. Os rótulos das etapas e os textos de aviso comunicam o estado também sem cor.

## Marca e grafismo

O K ocupa uma prancheta de 64 por 64 unidades. Os caminhos da haste e da diagonal são `M12 8 H24 L18 56 H6 Z` e `M40 8 H58 L32 32 L51 56 H32 L14 32 Z`. A versão horizontal usa letras vetoriais inclinadas, com KART em cor neutra e FLUX em azul. Mantenha a proporção do arquivo e uma margem livre equivalente a pelo menos um quarto da altura do símbolo.

| Uso | Fundo claro | Fundo escuro |
| --- | --- | --- |
| Símbolo | [SVG](../public/kartflux/simbolo-claro.svg) | [SVG](../public/kartflux/simbolo-escuro.svg) |
| Horizontal | [SVG](../public/kartflux/logo-claro.svg) | [SVG](../public/kartflux/logo-escuro.svg) |

O componente `Marca`, em `src/app/marca.tsx`, usa o logotipo horizontal por padrão. A propriedade `escura` seleciona a versão para fundo escuro. A propriedade `simbolo` seleciona o K independente. O texto alternativo é KartFlux. O ícone `src/app/icon.svg` e o favicon ICO de 16, 32, 48 e 64 pixels usam o símbolo sobre Midnight.

O [grafismo de movimento](../public/kartflux/fluxo.svg) combina curvas paralelas, luz azul e transparência gradual. Ele permanece estático e decorativo no login, na abertura da carteira, na ficha de cotação e na capa da proposta.

## Tipografia e componentes

A pilha local usa Segoe UI Variable Text, Segoe UI e as fontes sem serifa do sistema. O navegador não baixa fontes externas. Títulos usam peso forte e espaçamento compacto. Algarismos tabulares facilitam a comparação de mensalidades, adesões, limites e totais.

- **Login.** Acima de 850 px, o fundo Midnight contínuo recebe o grafismo `fluxo.svg`. A composição centralizada ocupa até 1120 px, com logotipo e slogan à esquerda e cartão branco de autenticação à direita. O cartão tem largura de 400 a 440 px, cantos arredondados e sombra discreta. No celular, a marca e o slogan permanecem na faixa superior, com o formulário abaixo.
- **Carteira.** A navegação combina ícones, texto e destaque da página atual. Em celulares a ação de nova negociação tem rótulo curto com o nome completo disponível para leitores de tela. Cartões, listas e funil compartilham indicadores e cores de etapa.
- **Cotador e histórico.** A ficha escura separa o contexto do veículo da comparação financeira. A escolha do plano combina controle, cor e contorno. Os valores mantêm a formatação e a origem de dados anteriores.
- **Proposta.** O documento prioriza identificação, validade, dados do veículo e preços finais. Os planos passam de colunas para uma pilha no celular. Coberturas adicionais podem ser expandidas. O contato usa o verde de atendimento.
- **Administração.** Cabeçalho escuro, navegação por ícones e títulos, filtros e área de edição. A lista e o formulário se empilham no celular.
- **Estados.** O componente Estado reúne marca, aviso e ação de recuperação quando aplicável. O carregamento do painel é local à rota administrativa. A página pública conserva a resposta HTTP 404 para propostas indisponíveis.

## Aprovação manual no ambiente real

A equipe aprovou a identidade KartFlux no login, no dashboard comercial, na proposta pública e no painel administrativo. A versão definitiva do login incorporou o fundo Midnight contínuo e o cartão de autenticação no desktop. O refinamento preservou integralmente a apresentação mobile já aprovada.

## Revisão visual local

Na revisão do login, a equipe conferiu a composição em 1280, 1440 e 1920 px. As capturas de 320 e 360 px mantiveram os mesmos hashes SHA-256 das respectivas imagens aprovadas antes do refinamento.

O roteiro usa serviços simulados e dados fictícios no Edge em 320, 360 e 1280 pixels. Abrange login, dashboard, negociações, funil, cotador, histórico, serviços administrativos e proposta pública. As capturas são artefatos de revisão externos ao repositório. A conferência por largura não substitui validação em aparelhos físicos, navegadores adicionais ou avaliação completa com tecnologias assistivas.
