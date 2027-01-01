# Where this comes from

The layout and most of the sidebar are changed copies of files that ship with the Herdr desktop app 0.1.21
(https://github.com/herdrdev/herdr-app, Apache License 2.0, full text in [LICENSE-APACHE.txt](LICENSE-APACHE.txt)).

| File here | Made from | What was changed |
|---|---|---|
| `layouts/workspaces.json` | `layouts/main.json` | uses the `workspaces` mod, has no Agents block, has the Latest button's pane header, uses `top-tabs` for the tab row, sends Ctrl+clicks to the viewer pack if it is there |
| `mods/jump-to-end/main.js` | `mods/sheet-pane/main.js` | adds the Latest button |
| `mods/top-tabs/main.js` | `mods/sheet-tabs/main.js` | adds the tabs of the files open in the viewer |
| `mods/top-tabs/sidebar.js`, `foot-left.svg`, `foot-right.svg`, `preview.svg` | the same files in `mods/sheet-tabs/` | nothing |
| `mods/workspaces/main.js` | `mods/sheet-side/main.js` | the + menu's folder commands, no Agents part |
| `mods/workspaces/menus.js` | `mods/sheet-side/menus.js` | menus for folders, settling, Explorer and copying the path; no worktree entries |
| `mods/workspaces/spaces.js` | `mods/sheet-side/spaces.js` | threads under each workspace, folders, settled workspaces, line counts, git inside WSL |
| `mods/workspaces/threads.js` | `mods/sheet-side/agents.js` | rows for agents, helpers and terminals, listed by workspace |
| `mods/workspaces/sidebar.js` | `mods/sheet-side/sidebar.js` | nothing |

`folders.js`, `groups.js`, `name-dialog.js` and `mods/top-tabs/file-tabs.js` are new and under the MIT licence of this repository.
