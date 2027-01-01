# Viewer

Ctrl+click a path in a Herdr terminal and the file opens in a pane beside it: Markdown looks as it does on GitHub, text and code are editable, pictures are shown. **For Windows only.** On macOS and Linux it passes every click on, so don't add it there.

![Viewer](preview.png)

## What you see

One pane to the right of the terminal. All colours come from the theme.

- **File tabs**, one for each open file: 12.5px, the shown one on `background` in medium weight, with an X. Files with the same name also show their folder, and a 6px `accent` dot marks unsaved text. With the workspaces pack they stand in the window's top row above the pane. Otherwise they are at the top of the pane, from two files on.
- **Header**, 34px: the file name while there are no tabs, "Unsaved" while there are edits, "Read-only" for a file it couldn't save exactly as it was, the folder in `muted`, and the buttons: Contents (a Markdown file with more than two headings), Edit or Preview (Markdown), Save (with edits), Show folder.
- **Notices** under the header in `raised`, each with its buttons: the file changed on disk, was deleted, another file has unsaved text, a page has pictures that would come from the web, or a page can't be shown formatted and why.
- **Markdown** with 20px at the sides:
  - headings, the first two levels with a line below; paragraphs, lists, tables and task lists
  - code blocks on `raised`, radius 6, 12.5px in the terminal font, with the language at the left and a Copy button at the right, coloured from the theme's ANSI colours
  - the five GitHub alerts with a 3px coloured bar, quotes, folded `<details>`, footnotes at the end, centred blocks, emoji names, pictures and badges
- **Editor** for everything else that is text: line numbers, folding and colours.
- **Pictures** fitted to the pane.

## How it behaves

- **Ctrl+click** on a path. Text and pictures open in the tab's viewer; the first click splits the pane, later ones add a tab there. A file that is already open is shown again, not opened twice. `file.js:12` opens the editor at line 12. Video, sound, PDF and HTML files open in the default program. Anything else, a missing file, or a file on another machine goes to Herdr as before.
- **Tabs:** a click shows the file, the X or a middle click closes it. One with unsaved text asks first. When they don't all fit, the strip scrolls with the wheel, and "‹ 3" and "3 ›" say how many are out of sight on that side; a click moves on. Below 200px there is only the wheel. Closing the last file closes the pane, unless it is the only one in its tab.
- **Links in Markdown** work the same way. `#heading` and footnotes scroll there, `/path` is meant from the top of the git repository, and web links open in the browser.
- **Ctrl+S** saves. If the file changed on disk meanwhile, it asks first. Without edits, the pane follows the file as an agent writes it (every 2 seconds, only while it is in view).
- **Unsaved text** is kept as a draft about a second after typing. It is there again after the pane, the tab or Herdr was closed.
- **Pictures from the web** are requested only after a click on Load, at most 100 for each click.
- Agent status plays no part. The one key is Ctrl+S, in `keys.json`.

## Add it

1. Copy `mods/viewer/` into `mods/` and merge `keys.json`.
2. Ctrl+click reaches the viewer only if the layout names it. At the root of the person's layout file, set `"link_handlers": ["viewer"]`, or add it to the list that is there. Herdr's own layouts (`main`, `terminals`, `win98`) are replaced on every start, so they need a copy first: `herdr-app do layout.clone '{"name":"main","as":"my-layout"}'`, with the name of the layout they use. This switches to the copy at once, so ask before.

The layout of the workspaces pack has that line already.

To take it out again: remove `viewer` from `link_handlers` and the `mod:viewer` entry from `keys.json`, ask the person to save and close any viewer pane that is still open in any tab, then delete `mods/viewer/`. If the layout was copied only for this pack and nothing else in it was changed, switch back to the original and delete the copy.

## Built from

- `link.js`: the link handler (`"link_handlers": [{ "kind": "file", "pattern": "." }]` in `mod.json`). It adds the file to shared `viewer.open` by tab (`{files, path, line, column, close, at}`) and runs `pane.split` with `mod: "viewer"`, or `pane.focus`.
- `main.js`: the view, with opening, editing, saving and drafts (shared `viewer.drafts`).
- `file-tabs.js`: the tabs, and `ask`, through which everything opens or closes a file. The workspaces pack has the same file in `mods/top-tabs`, because a mod can't import from another one. Keep the two identical.
- `blocks.js`: cuts Markdown into the blocks that `page.js` draws. `text.js`: path and text helpers. `picture.js`: temporary copies of pictures in `data/viewer/`. Tests: `bun test`.
- `vendor/markdown-libs.js`: marked 18.4.5, highlight.js 11.13.0 and gemoji 8.1.0 in one minified file, sha256 `6f7d31bfb7ccb4a48f761e841a66ad69c82d7af045a618433b257c58c5ea1fac`. To build it yourself, take `vendor/markdown-libs.entry.js` and run in an empty folder:

  ```sh
  bun add --exact marked@18.4.5 highlight.js@11.13.0 gemoji@8.1.0
  bun build markdown-libs.entry.js --minify --format=esm --outfile=markdown-libs.js
  ```

  The file here has one comment line on top of that, and the checksum is of the file with that line.
- `write.js`: turns the parsed text into the HTML that Herdr draws (`TextView.html`). `TextView.markdown` gets only tables with centred or right-aligned columns, rebuilt the same way, because the HTML view has no alignment.
- Herdr's `TextView` for running text, `EditorState` and `Editor` for the editor, `image` for pictures.
- Programs: `explorer.exe` (default programs, Show folder), `robocopy` (copies a picture into Herdr's folder, since Herdr draws only from there), `curl.exe` (web pictures after Load: http and https only, 20 MB and 20 seconds at most).
- Files: it reads what you click, the pictures on your disk that a page shows, and the files it links to when you click those. It writes only the file you save, and its copies in `data/viewer/`.

## Watch out

- **Deep nesting ends the app.** Herdr 0.1.21 runs out of stack on Markdown nested about 75 levels deep ([issue 2154](https://github.com/herdrdev/herdr-app/issues/2154)). Coloured code can nest without end too. The parser in `vendor/` counts its levels and gives up above 24, and the colouring doesn't recurse. Checking a text and then handing it to Herdr as it is doesn't work: Herdr's parser reads some texts differently. So `write.js` writes all of it anew, with every character of the file escaped and only tags of its own, no deeper than 24. That also keeps Herdr from asking a stranger's server for a picture. A page that is refused opens in the editor as plain text. Never try a deep text in the app you work in; `herdr-app check` runs in its own process.
- **Time limits.** Herdr stops a script after about half a second and a drawing after about 50 ms, and its JavaScript engine is about 30 times slower than bun. Parsing runs in 25 ms slices. Files over 300,000 characters, and pages too big to draw at once, open in the editor as plain text.
- **Regular expressions** that backtrack badly finish in bun and hang in Herdr. Test them in Herdr.
- **Links in a Markdown file come from strangers.** They must never reach another server (Windows would send it your login) or carry a quote into a command line. A link that a terminal prints is different: Herdr itself looks the path up before the viewer is asked, on a server too. `linkedFile` and `canCopy` in `text.js` see to that. An SVG that refers to a file outside itself isn't drawn, and a packed one neither (`harmless`). A symbolic link on your own disk that points to a server is followed like any other file.
- **Files not shown keep their editor** in `views`, with the cursor and undo steps. A new view or editor for each click would lose both.
- What the tabs need to know about their width is there only after they were drawn, so `measure` looks 30 ms later and redraws only if something changed. A "more" button takes room itself: shown in a strip that is too narrow, it pushes the tabs out, goes away, and comes back without end.
- Herdr drops the drive letter of a path in a terminal: of `D:/a/b.png` it reports `/a/b.png`. `link.js` finds the letter again in the text on screen. Paths with `\` aren't clickable in Herdr at all.
- Herdr reads files as UTF-8 up to 1 MiB, so bigger ones don't open, and the viewer refuses to save past that size.
- Herdr keeps a picture it has drawn under its path. Every copy gets a new folder.
- Explorer splits its command line at commas. Paths with a comma and no space are refused.
- Web pictures inside tables show as links, and `mailto:` links do nothing.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/viewer` passes, and so does `bun test` in that folder if Bun is installed.
- `echo C:/path/to/README.md` in a terminal, then Ctrl+click: the file opens formatted beside the terminal.
- Ctrl+click a second path: both files have a tab, and the first keeps its unsaved text and its cursor.
- Edit, type, Ctrl+S: the file on disk has the change and "Unsaved" is gone.
- Type without saving, close the pane, click the path again: the text is still there.
- A page with a badge from the web shows the notice, and the badge appears only after Load.
- Ctrl+click on an `.mp4` opens the default player.
