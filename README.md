# obsidian-vimium-plus-plus

a fork of [vimburton/obsidian-vimium-plus](https://github.com/vimburton/obsidian-vimium-plus) that brings full [vimium](https://github.com/philc/vimium) parity and a bunch of extra vim-style bindings to obsidian.

- **actual vimium parity**: fixes `yf` to yank links/paths to clipboard, fixes `J`/`K` tab direction (`J` prev, `K` next), adds count prefixes (`5j`, `2gt`), `o`/`T`/`:`/`ge`/`gE` omnibar & switchers, `yy`/`yu`/`p`/`P` clipboard flows, `<a-f>` multi-link queue hints, `yl` link text yanking, and `?` live help modal
- **external & obsidian-first extras**: adds `gx` (open active web viewer page in your browser or active note in your system default app), spatial split switching (`gh`/`gj`/`gk`/`gl`), heading jumps (`[h`/`]h`/`[[`/`]]`), raw source toggle (`gs`), tab pinning/duplicating/moving/popout, and zoom controls
- **reading-view find, visual mode & marks**: adds scoped `/` find with `n`/`N`/`*`/`#`, `v`/`V`/`c` visual & caret text selection in reading view, and local (`a-z`) + global (`A-Z`) marks
- **full web viewer parity**: brings hints (`f`/`F`/`<a-f>`/`yf`/`yl`), find, visual mode, marks, zoom, mute, reload, and tab actions inside obsidian's web viewer tabs too

![click hints shown over links, tabs, and the file tree after pressing f](assets/hints.png)

## modes

- **reading mode** (default): notes stay in reading view so vimium navigation, hints, find, marks, and tab/split controls work everywhere without touching the mouse
- **editing mode**: press `i` to switch the note into live preview with obsidian's built-in vim bindings (`h j k l`, insert, etc.); press `Esc` in normal mode to jump right back to reading mode
- **visual / caret mode**: press `v` or `V` in reading view (or web viewer) to select and yank text with vim motions without even leaving reading view

## keybindings (reading mode)

prefix most scrolling, hint, find, and tab commands with a number (like `5j`, `2d`, `3gt`, `2<<`).

### page navigation & scrolling

| key | what it does |
| --- | --- |
| `j` / `k` / `h` / `l` | scroll down / up / left / right |
| `d` / `u` (or `Ctrl`+`d` / `Ctrl`+`u`) | scroll half-page down / up |
| `Ctrl`+`y` | scroll up by step |
| `g g` / `Shift`+`G` | jump to top / bottom |
| `0` / `z H` | scroll to far left |
| `$` / `z L` | scroll to far right |
| `z h` / `z l` | scroll left / right |
| `z z` | center the scroll view |
| `r` / `Shift`+`R` | rerender note or reload / hard-reload web viewer |
| `y y` | copy active note's vault-relative path (or current web URL) |
| `y u` | copy `obsidian://open` URI for active note (or web URL) |
| `p` / `Shift`+`P` | open copied path, wikilink, or URL in current / new tab |
| `g x` | open active web viewer URL in browser, or active note in default app |
| `g i` | focus first visible text input |
| `[ [` / `] ]` | jump to previous / next heading (or prev / next page link in web viewer) |
| `[ h` / `] h` | jump to previous / next heading |
| `g u` / `g U` | reveal note in file explorer / collapse explorer (or go up URL / root in web viewer) |
| `g s` | toggle raw markdown source mode (or `view-source:` in web viewer) |
| `i` | enter editing mode (cursor lands near viewport center) |

### link hints

while hints are active: type the label to run, `Backspace` to undo a letter, `Esc` to cancel, or hold `Shift` on the final letter of `f` to open in a new tab.

| key | what it does |
| --- | --- |
| `f` | show hints and click/focus target in current tab |
| `Shift`+`F` | show hints and open target in new tab |
| `Alt`+`f` | queue mode: keep opening hinted links in background tabs until `Esc` |
| `y f` | yank hinted link URL or resolved vault path to clipboard |
| `y l` | yank hinted element's visible text to clipboard |

### find

| key | what it does |
| --- | --- |
| `/` | open scoped find bar in current note or web page (`\r` toggles regex, smartcase on) |
| `n` / `Shift`+`N` | jump to next / previous match |
| `*` / `#` | find currently selected text forward / backward |

### omnibar, switchers & commands

| key | what it does |
| --- | --- |
| `o` / `Shift`+`O` | omnibar (bookmarks, recent notes, all vault files, or typed URLs) in current / new tab |
| `b` / `Shift`+`B` | fuzzy-search bookmarks in current / new tab |
| `Shift`+`T` | switch between open tabs |
| `:` | open obsidian command palette |
| `g e` / `g E` | edit current note path or web URL in omnibar (current / new tab) |

### history, tabs, splits & zoom

| key | what it does |
| --- | --- |
| `Shift`+`H` / `Shift`+`L` | go back / forward in history |
| `Shift`+`J` / `g T` | switch to previous tab |
| `Shift`+`K` / `g t` | switch to next tab |
| `^` | jump to previously visited tab |
| `g 0` / `g $` | jump to first / last tab in current group |
| `< <` / `> >` | move current tab left / right |
| `t` / `y t` | open new tab / duplicate current tab |
| `x` / `Shift`+`X` | close tab / restore closed tab |
| `Shift`+`W` | move current tab to a new popout window |
| `Alt`+`p` / `g p` | pin or unpin current tab |
| `Alt`+`m` | mute or unmute active web viewer tab |
| `g f` / `g F` | cycle visible split panes / jump to main pane |
| `g h` / `g j` / `g k` / `g l` | focus split pane left / below / above / right |
| `z i` / `z o` / `z 0` | zoom in / out / reset zoom |

### marks

| key | what it does |
| --- | --- |
| `m` + `a-z` / `A-Z` | set local scroll mark (`a-z`) or vault-wide persistent global mark (`A-Z`) |
| `` ` `` or `'` + char | jump to mark (`` `` `` or `''` jumps back before last `gg` / `G` / `/` / heading jump) |

### visual & caret mode

| key | what it does |
| --- | --- |
| `v` / `Shift`+`V` | enter visual/caret mode or visual-line mode in reading view |
| `h` / `j` / `k` / `l` / `w` / `b` / `e` / `0` / `$` / `g g` / `Shift`+`G` | move or extend selection |
| `o` / `v` / `Shift`+`V` / `c` | swap selection ends / switch between visual, line, and caret modes |
| `y` / `Enter` / `Shift`+`Y` | copy selection (or whole line) to clipboard and exit |
| `p` / `Shift`+`P` | copy selection and open it as a note/URL in current / new tab |

### misc & custom bindings

| key | what it does |
| --- | --- |
| `?` | toggle the in-app keybindings help overlay |

you can bind any key, multi-key sequence (like `gT`), or modified key (like `<a-x>` or `<c-k>`) to obsidian commands or shell terminal commands (`{{path}}`, `{{folder}}`, `{{vault}}`) under **settings → vimium+**. custom bindings override built-ins when defined.

## web viewer tabs

when **web viewer integration** is enabled, vimium+ injects a lightweight self-contained controller into obsidian's core web viewer tabs. scrolling, hints (`f`, `F`, `Alt`+`f`, `yf`, `yl`), find (`/`, `n`, `N`, `*`, `#`), visual selection (`v`, `V`), marks, zoom, mute, reload, history, `gx`, and obsidian tab/pane keys all work inside web pages. `Esc` blurs focused page inputs, and a second `Esc` returns focus to obsidian.

## build & install

requires node.js 18+.

```bash
npm install
npm run dev      # esbuild watch -> main.js
npm run build    # type-check + production bundle
```

copy or symlink `manifest.json`, `main.js`, and `styles.css` into `<your-vault>/.obsidian/plugins/vimium-plus/`, then enable **vimium+** under settings → community plugins.
