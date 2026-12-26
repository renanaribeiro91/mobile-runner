# Tema e tokens da interface

Fonte única: `ui/src/app/styles/base/tokens.css` (as demais regras em `ui/src/app/styles/`, na ordem de `ui/src/app/shell/styles/styles.css`). O tema é o atributo `data-theme` em `<html>`.

- Padrão: `dark` (paleta original: fundo `#09111f`, superfície `#111d30`, borda `#2d405b`, texto `#f3f7ff`, destaque `#65ddc5`). Sem preferência salva, o app abre escuro, independentemente do sistema.
- `light`: tema claro (fundo `#f2f5f7`, superfície `#ffffff`, destaque `#0d6b56`).
- `auto`: segue `prefers-color-scheme`; só vale quando a pessoa escolhe o tema automático (monitor).
- Alternância: seletor Tema, por ícones (lua: tema escuro; sol: tema claro; monitor: tema automático, segue o sistema), no rodapé da navegação lateral; salvo em `localStorage` (`runner.theme`, com try/catch) e aplicado em `ui/src/app/theme/model/theme.ts` antes do primeiro render.
- Tokens: `--bg`, `--surface`, `--surface-2`, `--surface-hover`, `--surface-active`, `--line`, `--line-strong`, `--field-border`, `--text`, `--muted`, `--accent` (único destaque), `--ok`, `--warn`, `--danger`, `--focus`; raio 4/8/12; espaço em múltiplos de 4/8; altura de controle 36px; fonte Inter.
- Cores, espaços, tamanhos de fonte e raios em `ui/src` vêm só de tokens (`--space-*`, `--font-*`, `--radius-*`, cores). Valem os extras `--radius-pill` e `--radius-device` (raios), `--backdrop` (fundo de diálogo) e o grupo `--device-*`/`--rec-*` (moldura do aparelho e indicador de gravação, iguais nos dois temas). `--space-half` (2px) é o ajuste óptico de alinhamento de ícone, selo e legenda com a linha de texto. Larguras e alturas de elementos, pontos de quebra e bordas de 1px podem ficar em px.
- `--field-border`: borda de campos (input, select, textarea), botões e cartões de escolha; passa 3:1 contra a superfície nos dois temas (WCAG 1.4.11). `--line-strong` permanece para selos e divisórias.
- Contraste: todo texto passa AA (4,5:1) nos dois temas, inclusive sobre `--surface-hover`, `--surface-active` e fundos tingidos de `--ok`, `--warn` e `--danger`. Ao mudar um token, recalcule antes de entregar.
- Estrutura: `.side` ocupa a altura da janela inteira; o conteúdo da barra (`.side-inner`) é fixo e rola sozinho se a janela for baixa.
- Disclosure (`<details>`): o chevron é desenhado em CSS (`summary::before`), porque um `summary` com `display:flex` perde o triângulo do navegador. Um padrão só para todos os blocos recolhíveis.
- Em Ajustes, os blocos **Download das dependências (npm)** e **Liberar espaço** nascem recolhidos (o do token abre sozinho enquanto falta token). O botão do item pendente (Informar token, Liberar espaço) abre o bloco, rola até o campo e dá foco nele (`ui/src/shared/window/model/reveal.ts`).

