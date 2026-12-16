# AuthNexus（鉴枢）设计系统副本

Design system: authnexus-design v0.1.0（复制于 2026-11-13）

本目录的 `css/` 与 `fonts/` 自 `E:/CasuaIness/Personal/authnexus-design` 原样复制（未改动资产文件）。
`authnexus-theme.css` 是项目自有桥接层：把现有 `--color-*` 语义槽映射到鉴枢令牌，通过
`html[data-theme='authnexus']` 激活第三套主题，不改默认亮色 / 暗色主题。
`authnexus-scope.css` 是六件套的**作用域副本**：原文按 tokens → brand → base → components →
motion → shell 拼接后包在 `@layer authnexus-scope { @scope (html[data-theme='authnexus']) { … } }` 内，并把 `:root` / `html`
换成 `:scope`，因此只在第三套主题下生效——直接全局 import `css/index.css` 会污染默认亮色主题。
套一层 layer 是让 Tailwind 的 utilities 压过原文的 bare 标签 reset（否则 `button { color: inherit }` 会盖掉 `text-*`）。
更新资产副本时重新做同一拼接即可（六份原文不动）。

- 引入顺序：`fonts/fonts.css` → `authnexus-scope.css` → `styles.css` → `authnexus-theme.css`
- 主题键：沿用项目既有 `localStorage['ccp-theme']`，值可为 `light` / `dark` / `authnexus`
- 源仓库：`E:/CasuaIness/Personal/authnexus-design`（GitHub / Codeberg / Gitee：`yimolab/authnexus-design`）
