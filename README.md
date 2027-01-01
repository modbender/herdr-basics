# herdr-basics

Everyday parts for the [Herdr](https://herdr.dev) desktop app on **Windows**: open the files your agents mention, get back to the end of a terminal in one click, and see every agent and terminal under its workspace (Herdr calls these spaces).

There are three packs. Each works without the others. The pictures show them together: the sidebar in all three comes from the workspaces pack.

Herdr's own layouts stay as they are, and Ctrl+Shift+L switches between layouts, so you can go back at any time. What each pack runs is listed [below](#what-it-runs).

## [viewer](viewer/): files beside the terminal

![The viewer showing a README beside a terminal](viewer/preview.png)

Ctrl+click a path in a terminal and the file opens in a pane next to it. Each file you open gets its own tab.

- Markdown looks the way it does on GitHub: alerts, tables, task lists, footnotes, folded sections, coloured code with a Copy button. Pictures from the web stay unloaded until you click Load.
- Text and code open in an editor. Ctrl+S saves. If an agent changed the file in the meantime, the viewer asks before it overwrites anything, and unsaved text survives a closed pane or a restart.
- Pictures open in the pane. Videos, sound, PDFs and HTML files open in your default program.

## [workspaces](workspaces/): agents under their workspace

![The sidebar with folders, workspaces and their agents](workspaces/preview.png)

A layout whose sidebar lists each workspace with its agents and terminals below it. It replaces Herdr's separate Agents list, and its right-click menu has no worktree entries.

You can sort workspaces into folders and drag both where you want them. These folders exist only in the sidebar, so nothing on disk moves. The + menu opens a folder from disk or from WSL. Right-click a workspace to open it in Explorer or copy its path.

If you also use the viewer, the tabs of its files sit in the window's top row, level with the terminal tabs. Without this pack they are inside the viewer's pane.

## [latest-button](latest-button/): back to the end

![The Latest button at the bottom right of a terminal](latest-button/preview.png)

A "↓ Latest" button in the corner of every terminal that is scrolled up. Click it to jump to the end. Programs that fill the screen, such as vim, have no history in Herdr and get no button.

To do this, the pack replaces Herdr's pane header with a copy that has the button. The workspaces pack includes it.

## Install

Ask the agent running in Herdr, with the pack you want at the end of the address:

```text
Read ~/.config/herdr-app/AGENTS.md, then add this: https://github.com/modbender/herdr-basics/tree/main/viewer
```

The viewer and the Latest button change a few lines in your layout. Herdr's own layouts can't be changed, so if you use one of those, your agent asks you, makes a copy and switches to it. If you already have your own layout, it changes that one. The workspaces pack brings its own layout, already set up for the other two, and leaves yours alone.

To remove a pack, ask your agent the same way:

```text
Read https://github.com/modbender/herdr-basics/tree/main/viewer, then remove this pack from my Herdr: undo what it changed in my layout and keys.json, then delete its files.
```

For the Latest button, the pane header goes back to Herdr's `sheet-pane`. `mods/jump-to-end` belongs to both workspaces and latest-button, so keep it while you use one of them.

## What it runs

Mods are code with full access to your computer, so here is everything these start:

| Pack | Programs | Network | Files |
|---|---|---|---|
| viewer | `explorer.exe`, `robocopy`, `curl.exe` | only web pictures on a page, only after you click Load | reads what you click and the pictures on that page, writes what you save, keeps temporary picture copies in Herdr's own folder |
| workspaces | `git` by itself in each workspace, `hc` (Herdr's own command) for your list of machines and the Connect button, `wsl.exe`, `explorer.exe`, PowerShell for the WSL folder picker | only to machines you added to Herdr | reads git state only |
| latest-button | none | none | none |

Unsaved text and your folders are kept in Herdr's own `shared.json`. They stay there when you remove a pack, and come back if you add it again.

## Good to know

- Tried on Windows 11 with Herdr 0.1.21. The viewer does nothing on macOS and Linux and leaves your clicks to Herdr.
- Herdr only makes paths with forward slashes clickable: `D:/work/notes.md` works, `D:\work\notes.md` doesn't. If your agent prints backslashes, tell it to write `/`.
- Text files over 1 MiB don't open in the viewer. Markdown over 300,000 characters opens as plain text. Web pictures inside tables show as links.
- The workspaces pack contains changed copies of Herdr's layout, sidebar and tab row, and the Latest button a changed copy of its pane header, all from 0.1.21. Herdr's later changes to those parts don't reach the copies by themselves. The same goes for a layout your agent copies for you.
- This is a spare-time project. Bug reports are welcome, but an answer can take a while.

## Licence

MIT, see [LICENSE](LICENSE). The workspaces pack is built on Herdr's own sidebar, tab row and layout (Apache 2.0, see [workspaces/NOTICE.md](workspaces/NOTICE.md)), and the Latest button on its pane header ([latest-button/NOTICE.md](latest-button/NOTICE.md)). The viewer contains marked, highlight.js and gemoji, whose licences are in `viewer/mods/viewer/vendor/LICENSES.txt`.
