# Workspaces

A Herdr layout whose sidebar lists every workspace (Herdr calls them spaces) with its agents and terminals right below it. Workspaces can be sorted into folders, and both can be dragged into the order you want. Made for Windows, with WSL.

![Workspaces](preview.png)

## What you see

The window is Herdr's own `main` layout with a different sidebar. All colours come from the theme, type is the theme's interface font.

- **Sidebar**, 268px wide (44 to 480), background `chrome`. Three parts:
  - **Top**, 46px: a 28px search field ("Search or run" with its shortcut, opens the palette) and a button that folds or hides the sidebar.
  - **List**: a 30px heading "Workspaces" with their number and a + button, then the rows.
    - *Workspace*, 30px, or 46px with a git line: a 9px colour square or the name's leading emoji, the name, and a fold button with the number of threads. The git line (11.5px) shows only when there is something to say: a branch other than main or master, added lines in green, removed lines in red, commits ahead and behind.
    - *Threads*, indented behind a 1px line: a 28px row for each agent or terminal with its program's icon, its title, its age and its status. Agents started by another agent (helpers) sit below it in 25px rows. A workspace with one plain shell shows no thread row.
    - *Folder*, 30px: folder icon, name, number of workspaces. Its workspaces are indented 12px. An empty one says "Drag a workspace here".
    - *Settled*, at the end: workspaces put away, folded by default.
  - **Footer**, 32px: the current machine with a menu, and Settings.
- **Work area**: Herdr's tab bar, pane headers, and the Files and Changes panels. With the viewer pack, the files open in it have their tabs in the same row as the terminals' tabs, starting above the viewer's pane. Without it the row is Herdr's. A terminal that is scrolled up has a "↓ Latest" button at its bottom right.

## How it behaves

- **Agent status** on a thread: working is a turning ring in `working`; blocked is a "Needs you" label in `blocked` ("!" where space is short); done is a 7px dot in `done`; idle is an empty circle. Folded workspaces and folders show their most urgent status.
- **Click** a workspace to switch to it, a thread to go to its pane, a helper to peek at it. The arrow beside the number folds the threads.
- **Drag** a workspace onto another one to reorder, or onto a folder to file it. Drag a folder onto a loose workspace or another folder to move it. A 2px `accent` line shows where it lands. Letting go elsewhere cancels.
- **Right-click a workspace**: Rename, Open in Explorer, Copy path, Move to folder, Settle, Color, Close. **Right-click a folder**: Rename, or delete it and keep its workspaces.
- **The + menu**: New space, Browse folder, Browse WSL folder, New folder, and the last six folders opened. A WSL folder opens with a shell of its distro. The two Browse entries are in the command palette too.
- **Narrower than 160px** the sidebar is a rail with one square per workspace. Folders and threads don't show there.
- **File tabs** never take the room of the Changes button or the window buttons. A row too narrow for both kinds of tabs (about 470px) leaves them to the viewer, which draws them in its pane.
- No keys are bound beyond Herdr's.

## Add it

1. Copy `layouts/workspaces.json` into `layouts/`, and `mods/workspaces/`, `mods/top-tabs/` and `mods/jump-to-end/` into `mods/`. If `mods/jump-to-end/` is there already from the latest-button pack, keep it: it is the same.
2. Check the three mods with `herdr-app check`, then show the layout: `herdr-app do layout.switch '{"name":"workspaces"}'`. The layout the person used before stays as it was.

To take it out again: switch back to the earlier layout, then delete `layouts/workspaces.json`, `mods/workspaces/`, `mods/top-tabs/`, and `mods/jump-to-end/` unless another layout uses it.

## Built from

- `layouts/workspaces.json`: `root` (row) with `sidebar` (column: `sidebar-top`, `sidebar-lists` with `spaces`, `sidebar-footer`) and `work` (column: `tabs`, `work-body` with `sheet`, holding `main` and the hidden `panel`). `main` uses `jump-to-end` as its pane header. `link_handlers` names the viewer pack; Herdr skips it when that isn't there.
- `mods/workspaces/`: `main.js` (props `{part: "top" | "spaces" | "foot"}`, or `{menu}` for its popups), `spaces.js` (the list, git, dragging), `threads.js`, `menus.js`, `name-dialog.js`, `sidebar.js`. Without Herdr imports and tested with `bun test`: `folders.js` (paths, WSL) and `groups.js` (folders and their places).
- `mods/jump-to-end/`: Herdr's pane header with the Latest button. If it is there already from the latest-button pack, keep that one; the two are the same.
- `mods/top-tabs/`: Herdr's tab row with the viewer's file tabs. `file-tabs.js` is the same file as in the viewer pack. The viewer says where its pane is in shared `viewer.box`, and the row says in `viewer.top` whether it draws the tabs.
- Herdr's own mods and art: `new-menu`, the corners of a tab from `sheet-tabs`, `files`, `changes`, `machine-add`, the icons in `mods/workspace-chrome/`, and `frame/welcome/herdr.png`.
- Shared state: `workspaces.folders` (`[{id, name, spaces, above}]`, where `above` lists the loose workspaces the folder stands below), `workspaces.settled`, `workspaces.recent`, `space.colors`.
- Commands: `space.new`, `space.select`, `space.move`, `space.rename`, `space.close`, `pane.focus`, `terminal.peek`, `app.palette`, `app.settings`, `mod.open`, and its own `workspaces.browse`, `workspaces.browse-wsl`, `workspaces.recent-0` to `-5`.
- Programs: `git` in each workspace's folder (on its machine), `hc` for the list of machines, `wsl.exe` for WSL folders, `explorer.exe` for Open in Explorer, and PowerShell (`pwsh.exe`, else `powershell.exe`) for the WSL folder picker. The network is used only for machines the person added to Herdr: git in their workspaces, and the Connect button for a rebuilt one (`hc machine rm`, `hc machine add`).

## Watch out

- **The line counts run `git diff` unasked, and a folder can carry git settings that start programs** (a clean filter, `core.fsmonitor`) or a hook that git runs when it refreshes its index. A clone never brings them, an unpacked archive can. So every call turns `core.fsmonitor`, hooks and the index refresh off, submodules aren't looked into, and LFS runs with empty commands, because git also looks at files left out of the comparison. A folder whose own settings name another filter, or a partial clone, gets no line counts and no ahead/behind numbers (`harmless` and `NO_LFS` in `folders.js`). Herdr cuts a program's output at 8 MiB without saying so, so a very long list of settings counts as unsafe.
- **Not solved:** a `.git` that points to a folder on another server (`gitdir`, `core.worktree`) makes git look there, and Windows may send your login to it. Any git command in such a folder does the same, so don't open folders from people you don't trust.
- Folders exist only in this sidebar. Nothing on disk moves.
- A folder's place can't be a number: workspaces come and go and are moved by Herdr. Keep the ids of the workspaces above it, and add those that come there later, but not while a move is still on its way.
- Herdr can move a workspace only within its machine. Folders stand between this computer's workspaces; those of other machines follow.
- Git LFS: counting changed lines runs LFS's filter, which writes into `.git`. The folder watch sees that and asks for the next count, forever. Leave LFS files out of the count.
- Windows' git refuses repositories inside WSL as another user's, so those folders use the distro's own git through `wsl.exe`. Don't ask a distro that isn't running, or it wakes up again and again.
- Opening a folder of a sleeping distro stalls the window. Start the distro first (`wsl.exe -d <distro> --exec true`), then call `space.new`.
- A popup's pending calls end when it closes. The + menu therefore sends a command to the sidebar, and the sidebar opens the folder.
- Explorer splits its command line at commas. Folders with a comma and no space in their path get no "Open in Explorer".
- A mod learns where its pane is only from mouse events. Until the mouse has moved once, the row takes the viewer for the last pane on the right.
- The sidebar, the tab row and the layout are copies of Herdr 0.1.21's. Herdr's updates don't change them.
- On macOS and Linux the Explorer and WSL entries don't show. The rest has not been tried there.

## Done when

- `herdr-app check` passes for `mods/workspaces`, `mods/top-tabs` and `mods/jump-to-end`, and after `herdr-app do layout.switch '{"name":"workspaces"}'` the output of `herdr-app status` shows no errors.
- Two agents in one workspace show as two rows below it, with their status.
- + > New folder makes a folder. Dragging a workspace onto it files it, and the folder keeps its workspaces and its place after a restart.
- Dragging the folder below a loose workspace leaves it there.
- + > Browse WSL folder opens Windows' folder picker in the default distro, and the chosen folder opens with a shell of that distro.
- Right-click > Open in Explorer opens the folder.
- With the viewer pack: two files opened with Ctrl+click have tabs in the top row, above the viewer, and Changes and the window buttons are still there.
