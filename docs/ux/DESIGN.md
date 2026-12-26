---
name: Mobile Runner
version: 1
source: ui/src/app/shell/styles/styles.css, ui/src/app/theme/model/theme.ts, docs/referencia/tema-e-tokens.md 
themes: [dark, light, auto]   # padrão: dark. auto segue prefers-color-scheme e usa a paleta light
colors:
  dark:
    bg: "#09111f"
    surface: "#111d30"
    surface-2: "#0d1828"
    surface-hover: "#182a43"
    surface-active: "#1d3250"
    line: "#2d405b"
    line-strong: "#3e5879"
    field-border: "#5f7a9c"
    text: "#f3f7ff"
    muted: "#a8bcd5"
    placeholder: "#93a8c2"
    accent: "#65ddc5"
    accent-hover: "#86ead6"
    on-accent: "#062238"
    ok: "#92eec5"
    warn: "#ffd18a"
    danger: "#ff9faa"
    focus: "#8ab4f8"
    log-bg: "#060d19"
    log-text: "#cfdbee"
    tint: "12%"
  light:
    bg: "#f2f5f7"
    surface: "#ffffff"
    surface-2: "#f6f8fa"
    surface-hover: "#edf1f4"
    surface-active: "#e2eeea"
    line: "#d7dee4"
    line-strong: "#aebac3"
    field-border: "#7f8b97"
    text: "#17222a"
    muted: "#4a5a65"
    placeholder: "#5d6d78"
    accent: "#0d6b56"
    accent-hover: "#0a5644"
    on-accent: "#ffffff"
    ok: "#17664c"
    warn: "#7a4e0e"
    danger: "#a12b38"
    focus: "#0d6b56"
    log-bg: "#f1f4f6"
    log-text: "#22333c"
    tint: "9%"
typography:
  family: '"Inter Variable", system-ui, sans-serif'
  features: '"cv11", "ss01"'
  mono: 'ui-monospace, SFMono-Regular, Menlo, monospace'
  scale:
    font-sm: { size: 13px, use: "ajuda, selos, rótulos de campo, metadados, código" }
    font-md: { size: 14px, line-height: 1.5, use: "texto base, campos, botões" }
    title-sm: { size: 15px, weight: 650, use: "h3, nome da marca, resumo de bloco recolhível" }   # lacuna fechada (S9)
    font-lg: { size: 18px, weight: 650, line-height: 1.3, letter-spacing: "-0.01em", use: "h2" }
    font-xl: { size: 26px, weight: 650, line-height: 1.2, letter-spacing: "-0.02em", use: "h1" }
  weights: { regular: 400, medium: 500, semibold: 600, bold-title: 650, bold: 700 }
rounded:
  sm: 4px      # código inline, caminho
  md: 8px      # controles, linhas, avisos
  lg: 12px     # painéis e diálogos
  pill: 99px   # selos
spacing:
  space-1: 4px
  space-2: 8px
  space-3: 12px
  space-4: 16px
  space-6: 24px
  space-8: 32px
sizes:
  control-h: 36px
  nav-h: 40px
  badge-h: 24px
  sidebar-w: 248px
  page-max: 1240px
  reading-max: 72ch
  icon: { sm: 16px, md: 18px, lg: 32px }
breakpoints: { narrow: 760px, wide: 1100px }   # constantes de documentação: media query não lê var()
motion:
  fast: 120ms ease          # hover de botão e chevron
  spin: 1s linear infinite
  shimmer: 1.4s ease-in-out infinite
  reduced: "desligado por completo sob prefers-reduced-motion"
elevation: none            # plano: separação por borda e tom, sem sombra
components:
  button:           { height: 36px, padding-x: 16px, radius: 8px, weight: 600, bg: surface-hover, border: field-border }
  button-primary:   { bg: accent, text: on-accent, border: accent, hover: accent-hover }
  button-ghost:     { bg: transparent, text: muted, border: transparent }
  button-danger:    { bg: transparent, text: danger, border: "danger 55% sobre line" }
  field:            { height: 36px, radius: 8px, bg: surface-2, border: field-border, focus: "2px focus" }
  badge:            { height: 24px, radius: pill, size: font-sm, weight: 600, tones: [neutral, ok, warn, danger, accent] }
  notice:           { radius: 8px, padding: "8px 12px", tones: [danger-default, ok, warn] }
  panel:            { bg: surface, border: line, radius: 12px, padding: "16px 24px 24px" }
  nav-item:         { height: 40px, radius: 8px, active-bg: surface-active, active-icon: accent }
  tab:              { height: 40px, active-underline: "2px accent" }
  dialog:           { bg: surface, border: line, radius: 12px, padding: 24px, max-width: 440px, scrim: "rgba(0,0,0,.6)" }
  check-row:        { columns: "24px 1fr auto", padding-y: 12px, divider: line }
---

# DESIGN — Mobile Runner

Como o produto se parece. Este documento **registra o que já existe** em `ui/src/app/shell/styles/styles.css` (e os arquivos que ele importa) e `ui/src/app/theme/model/theme.ts` e **fecha as lacunas**; não propõe paleta nova. O comportamento está em [EXPERIENCE.md](EXPERIENCE.md). Decisões novas estão marcadas **[SUPOSIÇÃO]** (S9 em diante, continuando a numeração do EXPERIENCE, que vai até S8).

## Marca e estilo

- **Identidade existente:** nome "Mobile Runner", legenda "Rodar e testar apps", ícone de janela de aplicativo em quadrado de 36 px na cor de destaque, no topo da barra lateral. Não há logotipo, slogan ou paleta de marca além disso; este documento não os inventa.
- **Estilo:** calmo, denso na medida certa, técnico sem parecer terminal. Um painel por vez, separado por linhas e não por caixas dentro de caixas ("um nível só"). Uma única cor de destaque, verde-água, usada com economia: ação primária, estado ativo, foco.
- **Tom visual:** ferramenta de trabalho de empresa grande. Silêncio visual é qualidade: se um elemento não ajuda a próxima decisão, não existe.
- **Escuro é o padrão** (ambiente de dev, por horas). O claro tem o mesmo peso, não é adaptação.

## Cores

Duas paletas completas no frontmatter; todos os componentes usam só esses tokens.

**Papéis**
- **Fundo em camadas:** `bg` (janela) < `surface` (painel, barra lateral) ; `surface-2` (campo, bloco de código, cabeçalho de tabela) ; `surface-hover` e `surface-active` (interação e seleção).
- **Linhas:** `line` (divisor), `line-strong` (selos, divisores fortes), `field-border` (campos, botões, cartões de escolha; passa 3:1 contra a superfície nos dois temas, WCAG 1.4.11).
- **Texto:** `text` (principal), `muted` (apoio), `placeholder`.
- **Destaque único:** `accent`, com `accent-hover` e `on-accent` para texto sobre ele. Também é o texto de links.
- **Semântica:** `ok`, `warn`, `danger`. Usadas como texto, borda e fundo tingido (`color-mix` com `--tint`: 12% no escuro, 9% no claro). Nunca sozinhas: acompanham ícone e texto.
- **Foco:** `focus` (azul-claro no escuro, o próprio verde no claro), anel de 2 px com 2 px de afastamento.
- **Log:** `log-bg` e `log-text`, mais escuros que a superfície para separar saída técnica da interface.

**Contraste medido** (texto/fundo, escuro; claro): `text/bg` 17,60; 14,77 · `text/surface` 15,74; 16,17 · `muted/surface` 8,71; 7,14 · `text/accent` 9,82; 6,45 · `ok` 9,15; 6,03 · `warn` 8,92; 6,27 · `danger` 6,90; 6,23 · `accent` 7,86; 5,66. Todos atendem AA. Ao mudar um token, recalcule antes de entregar.

**Lacunas fechadas**
- **S9. Cores fixas do aparelho** (hoje literais no CSS: `#000`, `#05080f`, `rgba(9,17,31,.86)`, `#e5ecf6`, `#c3cedd`, `#28181d`, `#ffb4bb`, `#ff6b78`) viram tokens `--device-*` e `--rec-*`, **iguais nos dois temas**, porque representam hardware e gravação, não interface.
- **S10. Tom `info`:** não criar. Informação neutra usa `muted`; destaque usa `accent`. Cinco tons de selo bastam (neutro, ok, warn, danger, accent).
- **S11. Escurecimentos soltos** (`color-mix` a 6% na sessão atual, 8% na linha de log com erro, 55% e 45% em bordas de perigo/aviso) viram um conjunto nomeado de níveis de tingimento (`--tint`, `--tint-soft`, `--tint-border`). Valores atuais preservados.
- **Duplicação:** o bloco do tema claro está repetido em `[data-theme="light"]` e em `[data-theme="auto"]` dentro de `prefers-color-scheme`. Manter um só, com o outro gerado, para os dois não divergirem.

## Tipografia

- **Família:** Inter Variable (empacotada, funciona offline), com `cv11` e `ss01`. Mono (`ui-monospace`, Menlo) **reservada** para caminho, comando, código, log e identificador técnico, nunca para texto corrido.
- **Escala:** 13 / 14 / 15 / 18 / 26 px (frontmatter). Texto auxiliar nunca abaixo de 13 px. Títulos usam peso 650 e espaçamento de letra levemente negativo.
- **Pesos:** 400 corpo, 500 navegação, 600 rótulos e botões, 650 títulos, 700 selo de contagem e gravidade de log.
- **Medida:** texto corrido no máximo 72 caracteres.
- **Números** de tempo e contagem com `font-variant-numeric: tabular-nums`.
- **S12. Lacuna:** o 15 px (títulos de bloco, marca) existe no CSS sem token; passa a se chamar `title-sm`.

## Layout e espaçamento

- **Grade:** espaço em múltiplos de 4 e 8 (4, 8, 12, 16, 24, 32). Altura de controle 36; navegação e abas 40.
- **Estrutura:** duas colunas, barra lateral de 248 px (altura da janela, rola sozinha se a janela for baixa) e área principal fluida. A página é centralizada, até 1240 px, com margem lateral `clamp(20px, 2.5vw, 40px)`.
- **Ritmo:** painéis com `16 / 24 / 24`, blocos internos separados por linha e 16 px, linhas de lista com 12 px acima e abaixo.
- **Breakpoints:** 760 px (barra lateral vira faixa, ações descem, colunas somem) e 1100 px (painel de aparelho empilha, histórico simplifica). Documentados como constantes porque media query não lê variável.
- **Fora da grade hoje:** 2, 6, 10, 20, 40 e 48 px aparecem em ajustes finos (selo, margem principal, espaço final da página). Aceitos como exceção; não criar novos sem motivo.
- **S13. Lacuna:** ícones em três tamanhos fixos: 16 (dentro de botão e campo), 18 (estado e navegação), 32 (estado vazio).

## Elevação

**Plana, por decisão.** Não existem sombras. Hierarquia vem de três coisas: tom de fundo (`bg` < `surface` < `surface-hover`), borda (`line`) e, no diálogo, o véu (`rgba(0,0,0,.6)`) por trás. Faixa lateral de 3 px em `accent` marca a sessão atual; em `danger`, linha de log com erro.

- **S14.** Manter assim. Sombra só se um dia houver menu flutuante ou popover; até lá, não.
- `z-index`: só o link "Ir para o conteúdo" (10) e o indicador de gravação sobre o aparelho. Qualquer novo uso exige justificativa.

## Formas

- **Raios:** 4 (código inline, caminho), 8 (controles, linhas, avisos, cartões de escolha), 12 (painéis, diálogos), 99 (selos, contador da navegação).
- **Exceções do aparelho:** moldura de celular com raio de 26 px (18 px na captura) e borda de 6 a 7 px: é o desenho do objeto físico, não da interface.
- **Bordas:** sempre 1 px; 2 px só para foco e sublinhado ativo das abas.
- **Ícones:** biblioteca Lucide, traço, `aria-hidden` quando decorativos. Estado sempre com ícone + texto (check, alerta, relógio, interrogação).

## Componentes

Cada componente usa apenas tokens. Comportamento: EXPERIENCE seção 5.

- **Botão:** 36 px, raio 8, peso 600, uma linha. Variantes: **secundário** (padrão, fundo `surface-hover`, borda `field-border`), **primário** (fundo `accent`, um por área), **ghost** (sem fundo e sem borda, texto `muted`), **perigo** (contorno e texto `danger`, nunca preenchido). Hover clareia o fundo; desabilitado usa `surface-2` e `muted`; ocupado usa cursor de progresso.
- **Campo, seleção, área de texto:** 36 px, `surface-2`, borda `field-border`, raio 8, foco com anel de 2 px. Seta do select desenhada em CSS. Rótulo acima (13 px, peso 600).
- **Selo:** 24 px, pílula, 13 px peso 600; tom por `data-tone`: borda a 50% e fundo tingido.
- **Aviso:** raio 8, borda e fundo tingidos do tom; padrão é perigo (`role="alert"`), com variantes ok e atenção.
- **Painel:** `surface`, borda `line`, raio 12. Um nível: dentro dele só linhas, nunca outro painel.
- **Linha de lista e de verificação:** divisor `line`; verificação em três colunas (ícone 24, texto, ação); em janela estreita a ação desce.
- **Navegação lateral:** item de 40 px; ativo com fundo `surface-active`, peso 600 e ícone em `accent`. Contador de pendências em pílula `danger`.
- **Abas:** 40 px, sublinhado de 2 px em `accent` na ativa.
- **Recolhível:** chevron desenhado em CSS, gira 90° ao abrir, `120ms`.
- **Diálogo:** `surface`, borda `line`, raio 12, 440 px no máximo, ações à direita (Cancelar à esquerda de perigo).
- **Bloco de código:** `surface-2`, barra de título com Copiar, rolagem interna até 320 px.
- **Caminho curto:** mono 13 px, início truncado, últimos dois níveis fixos.
- **Esqueleto e progresso:** linhas de 44 px com brilho de 1,4 s (parado sob movimento reduzido); barra de 6 px com `accent`.
- **Aparelho:** moldura 9:19,5 com altura até 520 px, véu escuro com mensagem, barra de ferramentas centralizada, indicador de gravação.
- **Banner de atualização:** faixa no topo da área principal, ícone + frase + ação primária; fecha com X.

## Faça e Não Faça

**Faça**
- Use só os tokens do frontmatter; recalcule contraste ao mudar qualquer um.
- Teste todo componente nos três temas e a 360 px de largura.
- Separe com linha e tom antes de pensar em caixa ou sombra.
- Reserve `accent` para o que a pessoa deve fazer a seguir.
- Combine cor com ícone e texto em todo estado.
- Mostre caminho e texto comprido truncados, com o completo ao alcance.
- Escreva o rótulo em português de produto (ver EXPERIENCE seções 3 e 4).

**Não faça**
- Não invente cor, gradiente, sombra, fonte ou raio fora desta lista.
- Não coloque painel dentro de painel dentro de painel.
- Não use cor como único sinal; não use vermelho preenchido em botão.
- Não use mono para texto corrido, nem Inter para código e caminho.
- Não mostre JSON, código de erro, status em caixa alta, hash ou id na tela (EXPERIENCE seção 4).
- Não anime além do necessário; nada de movimento que ignore `prefers-reduced-motion`.
- Não hardcode `#000`, `#fff` ou rgba na tela: entra token.

## Suposições a contestar (design)

| # | Suposição |
|---|---|
| S9 | Cores do aparelho e da gravação viram tokens `--device-*` e `--rec-*`, iguais nos dois temas |
| S10 | Não existe tom "info"; cinco tons de selo bastam |
| S11 | Tingimentos soltos (6%, 8%, 45%, 55%) viram níveis nomeados com os valores atuais |
| S12 | O 15 px recebe o nome `title-sm` |
| S13 | Ícones em três tamanhos: 16, 18, 32 |
| S14 | A interface continua sem sombras; sombra só com menu flutuante |
