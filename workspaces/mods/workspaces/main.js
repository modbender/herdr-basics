// Changed copy of Herdr's sheet-side (herdr-app 0.1.21, Apache-2.0).
import { View, div, image } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { checking, exec, keys, layout, nextCommand, notify, openOverlay, pickFolder, props, run, setShared, shared, spaces, theme, updates, window } from "herdr";
import { distros, spaceFor, withRecent, wslPath } from "./folders.js";
import { SidebarMenu, formatShortcut, icon } from "./menus.js";
import { NameDialog } from "./name-dialog.js";
import { SpaceList } from "./spaces.js";
import { SIDEBAR, DEFAULT_SIDEBAR_WIDTH, expanded, findNode, sidebarMode, rememberWidth, toggleSidebar } from "./sidebar.js";

// Herdr's picker can't start inside WSL, so this opens Windows' own one there.
async function pickWslFolder() {
  const list = await exec("wsl.exe", ["-l", "-q"]);
  const [distro] = distros(list.stdout);
  if (list.code !== 0 || !distro) throw new Error("No WSL distro found.");
  const start = `\\\\wsl.localhost\\${distro}\\home`.replace(/'/g, "''");
  const args = ["-NoProfile", "-STA", "-Command", `
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.Windows.Forms
    [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
    $null = Test-Path -LiteralPath '${start}'
    $owner = [Windows.Forms.Form]@{ TopMost = $true; ShowInTaskbar = $false; Opacity = 0; StartPosition = 'CenterScreen' }
    $owner.Show(); $owner.Activate()
    $dialog = [Windows.Forms.FolderBrowserDialog]@{ Description = 'Open a WSL folder' }
    if ($PSVersionTable.PSVersion.Major -ge 7) { $dialog.InitialDirectory = '${start}'; $dialog.UseDescriptionForTitle = $true } else { $dialog.SelectedPath = '${start}' }
    if ($dialog.ShowDialog($owner) -eq 'OK') { [Console]::Write($dialog.SelectedPath) }
    $owner.Close()`];
  // PowerShell 7 has the better dialog, but Windows comes with the older one only.
  const seven = await exec("pwsh.exe", ["-NoProfile", "-Command", "exit 0"]).then(r => r.code === 0, () => false);
  const r = await exec(seven ? "pwsh.exe" : "powershell.exe", args, { timeout: 600000 });
  if (r.code !== 0) throw new Error(r.stderr.trim() || "The folder picker failed.");
  return r.stdout.trim() || null;
}

export default class Workspaces extends View {
  init(_props, cx) {
    const options = props();
    if (options?.menu) { this.menu = options.menu === "name" ? new NameDialog(options, cx) : new SidebarMenu(options, cx); return; }
    this.part = options?.part ?? "spaces";
    const persist = !checking();
    if (this.part === "spaces") {
      this.spaces = new SpaceList(cx, persist);
      this.scroll = ScrollHandle.new();
      if (persist) cx.spawn(async cx => {
        for (;;) {
          const command = await nextCommand();
          const recent = /^recent-(\d+)$/.exec(command);
          if (command === "browse") this.open(() => pickFolder({ prompt: "Open" }), cx);
          else if (command === "browse-wsl") this.open(pickWslFolder, cx);
          else if (recent) this.open(() => shared("workspaces.recent")?.[Number(recent[1])], cx);
        }
      });
    }
  }

  open(choose, cx) {
    if (this.opening) { notify({ title: "Still opening the last folder", level: "info" }); return; }
    this.opening = true;
    cx.spawn(async () => {
      try {
        const folder = await choose();
        if (!folder) return;
        // Opening a folder of a sleeping distro would hold up the window until it has started.
        const wsl = wslPath(folder);
        if (wsl) {
          const started = await exec("wsl.exe", ["-d", wsl.distro, "--cd", wsl.path, "--exec", "true"], { timeout: 60000 });
          if (started.code !== 0) throw new Error(`${wsl.distro} couldn't open ${wsl.path}.`);
        }
        setShared("workspaces.recent", withRecent(shared("workspaces.recent"), folder));
        run("space.new", spaceFor(folder));
      } catch (e) {
        notify({ title: "Couldn't open the folder", body: String(e?.message ?? e), level: "error" });
      } finally { this.opening = false; }
    });
  }

  button(t, id, glyph, label, action) {
    return h_flex().id(id).size(26).flex_none().items_center().justify_center().rounded(7)
      .text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer().tooltip(label)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action).child(icon(glyph, 15));
  }

  search(t, mac, width) {
    const hint = formatShortcut(keys().find(k => k.section === "global" && k.action === "app.palette")?.keys, mac);
    return h_flex().id("sheet-search").h(28).flex_1().min_w(0).items_center().px(9).gap(8).rounded(7)
      .bg(t.hover).text_color(t.dim).hover(s => s.bg(t.selected).text_color(t.foreground)).cursor_pointer()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(() => run("app.palette"))
      .child(image("frame/welcome/herdr.png").size(16).rounded(4).flex_none())
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).child("Search or run"))
      .when(Boolean(hint) && width >= 210, el => el.child(div().flex_none().text_size(11).child(hint)));
  }

  top(t, narrow, mac, width) {
    const label = narrow ? "Expand sidebar" : sidebarMode() === "hide" ? "Hide sidebar" : "Fold sidebar";
    const toggle = this.button(t, "sheet-sidebar-toggle", "sidebar", label,
      toggleSidebar);
    const hasLights = mac && !window()?.fullscreen;
    if (narrow) {
      // The bottom expand button stays clear of the native title bar at any zoom.
      const rail = h_flex().size_full().justify_center();
      return hasLights && window()?.titlebar === "none" ? rail : rail.pt(11).items_center().child(toggle);
    }

    // The window buttons take this row's left side, so the search field sits under them.
    // pt(11): the row's middle meets the tab labels' (46 - 35/2), one line across the top.
    if (hasLights) return h_flex().size_full().pt(11).pr(8).items_center().justify_end().child(toggle);
    return h_flex().size_full().pt(11).pl(10).pr(8).gap(3).items_center().child(this.search(t, mac, width)).child(toggle);
  }

  heading(t, title) {
    return h_flex().h(30).flex_none().px(8).items_center().justify_between()
      .text_size(11.5).font_medium().text_color(t.dim).child(title);
  }

  footer(t, narrow) {
    const machine = spaces().find(s => s.active)?.machine ?? null;
    const label = machine ?? "This computer";
    const openMachines = () => openOverlay({ mod: "workspaces", kind: "popup", width: 220, height: 320,
      props: { menu: "machines" } });
    const { app, mode } = updates();
    const settings = this.button(t, "sheet-settings", "settings", "Settings", () => run("app.settings"))
      .relative().when(Boolean(app.ready || (app.available && !(mode === "auto" && app.downloading))), el => el.child(div().absolute().top(3).right(3).size(5).rounded_full().bg(t.accent)));
    if (narrow) return h_flex().size_full().items_center().justify_center()
      .child(this.button(t, "sheet-machines", machine ? "server" : "monitor", label, openMachines).w(22))
      .child(settings.w(22));

    // A hairline like the one over Agents: a long list ends here instead of running into the footer.
    return h_flex().size_full().px(8).items_center().justify_between().border_t(1).border_color(t.border)
      .child(h_flex().id("sheet-machines").h(28).min_w(0).px(8).gap(9).items_center().rounded(7)
        .text_size(12.5).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer().on_click(openMachines)
        .child(icon(machine ? "server" : "monitor", 15))
        .child(div().min_w(0).truncate().child(label)).child(icon("chevron-down", 13)))
      .child(settings);
  }

  revealSpace() {
    if (this.spaces.activeAt >= 0) this.scroll.scroll_to_item(this.spaces.activeAt);
  }

  cancelSpaceDrag(cx) {
    if (this.spaces.pressed === null) return;
    this.spaces.pressed = this.spaces.over = null;
    cx.notify();
  }

  spaceList(t, narrow, mac, width) {
    const searchRow = mac && !narrow && !window()?.fullscreen;
    const allSpaces = spaces();
    const spaceRows = this.spaces.rows(t, narrow, allSpaces);
    const active = allSpaces.find(s => s.active)?.id;
    if (active !== this.revealed || this.spaces.activeAt !== this.revealedAt || this.narrow !== narrow) {
      this.revealed = active;
      this.revealedAt = this.spaces.activeAt;
      this.narrow = narrow;
      this.revealSpace();
    }
    return v_flex().size_full().min_h(0).text_size(13)
      .on_window_mouse_move((e, cx) => {
        if (e.pressed_button !== "left") this.cancelSpaceDrag(cx);
      })
      .when(searchRow, el => el.child(h_flex().flex_none().px(8).child(this.search(t, mac, width))))
      .child(this.heading(t, narrow ? "" : h_flex().gap(6).items_center().child("Workspaces").child(div().opacity(0.8).child(String(allSpaces.length)))).mt(1).mx(narrow ? 0 : 8)
        .when(narrow, el => el.justify_center().px(0))
        .child(this.button(t, "sheet-new-space", "plus", "New workspace", () => openOverlay({ mod: "workspaces", kind: "popup", width: 290, height: 340, props: { menu: "new" } }))))
      .child(v_flex().id("sheet-spaces").flex_1().min_h(0).px(narrow ? 0 : 8)
        .overflow_y_scrollbar().mode("hover").track_scroll(this.scroll)
        .on_size_change((_size, cx) => {
          if (this.spaces.activeAt < 0) return;
          this.revealSpace();
          cx.notify();
        })
        .on_mouse_up("left", (_e, cx) => this.cancelSpaceDrag(cx))
        .children(spaceRows));
  }

  render() {
    const t = theme();
    if (this.menu) return this.menu.render(t);
    const root = layout();
    const node = findNode(root, SIDEBAR.id);
    const width = node?.size?.px ?? DEFAULT_SIDEBAR_WIDTH;
    const narrow = !expanded(width);
    if (this.part === "top") rememberWidth(root, node);
    switch (this.part) {
      case "top": return this.top(t, narrow, window()?.platform === "macos", width);
      case "foot": return this.footer(t, narrow);
      default: return this.spaces ? this.spaceList(t, narrow, window()?.platform === "macos", width) : div().size_full();
    }
  }
}
