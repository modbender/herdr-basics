# Latest button

Herdr's pane header, plus a small "↓ Latest" button at the bottom right of every terminal that is scrolled up into its history. A click jumps back to the end.

![Latest button](preview.png)

## What you see

- The pane header looks the same as in Herdr's own layout: program icon, name, folder and branch, status, and the split, zoom and close buttons while the pointer is on it.
- The button is 78 by 28px, 14px from the right edge of its terminal and about 12px above the bottom, in 12.5px medium text on `popover` with a `border` line and radius 8. While a terminal is at its end there is no button.

## How it behaves

- Every terminal has its own button, in its own corner. A viewer or another pane beside it stays free.
- It shows while the terminal is scrolled up (`scroll.from_bottom` above 0), as soon as the mouse has moved once in the window. When a pane changes its width without the mouse, the button hides until the next move.
- A click scrolls that terminal to its end and puts the keyboard there. The button goes away.
- Menus, dialogs and the command palette cover it. It goes away with its tab and its pane.
- Programs that fill the screen (vim, less) have no history in Herdr, so there is no button.
- Agent status looks as it does in Herdr's header: working is a turning ring, blocked a "Needs you" label, done a dot, idle nothing. No keys are bound.

## Add it

1. Copy `mods/jump-to-end/` into `mods/`. If it is there already from the workspaces pack, keep it: it is the same.
2. The person's layout has to use it as its pane header. Herdr's own layouts (`main`, `terminals`, `win98`) are replaced on every start, so they need a copy first: `herdr-app do layout.clone '{"name":"main","as":"my-layout"}'`, with the name of the layout they use. This switches to the copy at once, so ask before.
3. In the layout, find the node that shows the tab's terminals (`"content": { "tab": "active" }`, called `main` in Herdr's layout) and set the header's mod:

   ```json
   "pane": { "header": { "content": { "mod": "jump-to-end" }, "height": 32 } }
   ```

   Keep everything else that stands there.

If the header there is not `sheet-pane`, say so before you replace it. To take the button out again, set the mod that was there before (`sheet-pane` in Herdr's layout), then delete `mods/jump-to-end/`, unless the workspaces layout still uses it. If the layout was copied only for this pack and nothing else in it was changed, switch back to the original and delete the copy.

The workspaces pack has this button already.

## Built from

- `mods/jump-to-end/main.js`, one view used twice: as the pane header (`props().pane`), and as the button (`props().overlay` is set).
- The button is a window of its own: `openOverlay({ mod: "jump-to-end", kind: "window", frame: "none", at, props: { pane } })`.
- `herdr` functions: `panes`, `focused`, `settings`, `theme`, `props`, `openOverlay`, `closeOverlay`, `run("terminal.scroll")`, `run("pane.focus")`, and the header's `pane.split`, `pane.zoom`, `pane.close`.
- Icons from Herdr's `mods/pane/` and `mods/workspace-chrome/`.
- It runs no programs, reads no files and uses no network.

## Watch out

- A floating block belongs to a layout node, so it sits in the corner of the whole tab and lands on top of whatever pane is there. That is why this is a pane header.
- Nothing in a header can be drawn outside it. A `Popup` can, but it covers dialogs and menus too.
- Herdr tells where a header is only in mouse events. `on_window_mouse_move` reports the element's `bounds` even while the pointer is elsewhere.
- Nothing tells how high a pane is. The height comes from the number of rows, the font size and a row height of 1.32, which fits JetBrains Mono. Rows are whole pixels, so round down, or the error grows with every row. With another font the button can sit a little higher or lower.
- Live data redraws only the mod's own view, not one made with `cx.new`.
- After a change of the file, buttons that were open belong to the old code. They close themselves when `shown` doesn't know them.
- The header is a copy of Herdr 0.1.21's. Herdr's updates don't change it.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/jump-to-end` passes and `herdr-app status` shows no errors.
- With a long output, scrolling up shows the button in that terminal's corner. Clicking it returns to the last line and hides it.
- With two terminals, both scrolled up, each has its own button.
- With the command palette open, the button is below it.
