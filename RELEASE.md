# obsidian-vimium-plus-plus v0.1.0

first release of `obsidian-vimium-plus-plus`, a fork of [vimburton/obsidian-vimium-plus](https://github.com/vimburton/obsidian-vimium-plus) bringing full [vimium](https://github.com/philc/vimium) parity, extra obsidian navigation, and matching web viewer support.

## fixes & parity

- **link & text yanking (`yf`, `yl`):** `yf` now shows hints on copyable links, vault paths, tags, and file-tree items and copies the resolved target to the clipboard; `yl` copies visible link text.
- **tab switching (`J`/`K`):** fixed reversed defaults so `J` moves left and `K` moves right like vimium, plus `gt`, `gT`, `g0`, `g$`, `^` (mru tab), `<<`/`>>` tab reordering, `yt` duplicate, `W` popout window, and `<a-p>`/`gp` pin toggle.
- **count prefixes & modified keys:** prefix motions and tab keys with numbers (like `5j`, `2d`, `3gt`, `2<<`), plus support for `<a-...>`, `<c-...>`, and macOS option key codes.
- **omnibar & switchers (`o`, `O`, `T`, `:`, `ge`, `gE`):** cleared the default `o`/`p` overrides, expanded omnibar search to include all vault files alongside bookmarks/recent files/URLs, added `T` open-tab switcher, `:` command palette, and `ge`/`gE` path/URL editing.

## new features

- **external open (`gx`):** opens the active web viewer page in your system browser or the active note in its default os application.
- **clipboard & navigation (`yy`, `yu`, `p`, `P`, `gs`, `r`/`R`, `gu`/`gU`, `gi`, `[h`/`]h`/`[[`/`]]`):** copy vault-relative path (`yy`) or `obsidian://open` URI (`yu`), open clipboard links/paths (`p`/`P`), toggle raw source (`gs`), jump headings, focus inputs, and scroll horizontally (`h`/`l`/`0`/`$`/`zH`/`zL`/`zz`).
- **split panes & zoom (`gh`/`gj`/`gk`/`gl`, `gf`/`gF`, `zi`/`zo`/`z0`):** spatial split pane focusing, pane cycling, and zoom controls.
- **scoped find (`/`, `n`, `N`, `*`, `#`):** bottom-right find hud with smartcase, `\r`/`\R` regex toggle, match counts, and search history.
- **visual & caret mode (`v`, `V`, `c`):** select and yank text in reading view using vim motions without switching into the editor.
- **marks & help (`m`, `` ` ``, `'`, `?`):** local per-note/page marks (`a-z`, `` `` ``/`''` jump-back), vault-persisted global marks (`A-Z`), and a `?` keybindings overlay.
- **web viewer parity:** brings hints (`f`/`F`/`<a-f>`/`yf`/`yl`), find, visual selection, marks, mute (`<a-m>`), zoom, reload, `gx`, and tab/pane controls inside web viewer tabs.
