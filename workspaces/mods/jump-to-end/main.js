// Herdr's own pane header (sheet-pane), plus "↓ Latest" in the corner of a terminal that is scrolled up.
import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, closeOverlay, focused, home, openOverlay, panes, props, run, settings, theme } from "herdr";

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

function programInk(theme, background) {
  const rgb = [1, 3, 5].map(i => parseInt(background.slice(i, i + 2), 16));
  const linear = channel => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  const light = 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
  const black = (light + 0.05) / 0.05;
  const white = 1.05 / (light + 0.05);
  const ink = black >= white ? 0 : 255;
  const mix = weight => "#" + rgb.map(channel =>
    Math.round(channel + (ink - channel) * weight).toString(16).padStart(2, "0")
  ).join("");
  const foreground = mix(1);
  return {
    ...theme, foreground, muted: foreground, dim: mix(0.78), hover: mix(0.12),
    accent: foreground, working: foreground, blocked: foreground, done: foreground,
  };
}

const WIDTH = 78, HEIGHT = 28;
// By pane: { id, x, y } of its open button. On globalThis, so that sessions running different loads of this file share it.
const shown = globalThis.latestButtons ??= new Map();
const drop = pane => { const open = shown.get(pane); shown.delete(pane); if (open) closeOverlay(open.id); };
const scrolledUp = p => p?.terminal && p.scroll?.from_bottom > 0 && p.tab === focused()?.tab && !panes().some(o => o.tab === p.tab && o.zoomed && o.pane !== p.pane);

// The button is a small window of its own: nothing in a header can stand outside it, and a popup would cover dialogs.
function button(cx) {
  const { pane, overlay } = props(), t = theme(), mine = shown.get(pane)?.id === overlay; // not after a reload of this file
  if (!checking() && !(mine && scrolledUp(panes().find(p => p.pane === pane)))) {
    cx.timer.after(0, () => closeOverlay(overlay));
    return div();
  }
  return h_flex().id("latest").size_full().items_center().justify_center().rounded(8).border(1).border_color(t.border).bg(t.popover)
    .text_size(12.5).font_medium().text_color(t.foreground).cursor_pointer().hover(s => s.bg(t.raised)).tooltip("Scroll to the end")
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click(() => {
      const terminal = panes().find(p => p.pane === pane)?.terminal;
      if (!terminal) return;
      run("terminal.scroll", { to: "bottom", terminal });
      run("pane.focus", { pane });
    })
    .child("↓ Latest");
}

export default class JumpToEnd extends View {
  init() { this.hovered = false; }

  // Herdr tells where a header is only with the mouse's moves, and nowhere how high a pane is: its rows say that.
  latest(p) {
    const pane = props()?.pane, open = shown.get(pane), up = this.at && scrolledUp(p);
    if (!up) { drop(pane); return; }
    const s = settings(), zoom = s.zoom ?? 1;
    // shortcut: 1.32 is JetBrains Mono's row height and nothing tells another font's, so there the button sits higher or lower. Rows are whole pixels.
    const row = Math.floor((s.font_size ?? 14) * 1.32 * (s.terminal_line_height ?? 1) * zoom);
    const spot = { x: Math.round(this.at.x + this.at.width - (WIDTH + 14) * zoom),
      y: Math.round(this.at.y + this.at.height + p.scroll.len * row + (2 * (s.terminal_padding?.[1] ?? 0) - HEIGHT - 12) * zoom) };
    if (spot.x === open?.x && spot.y === open.y) return;
    drop(pane);
    shown.set(pane, { ...spot, id: openOverlay({ mod: "jump-to-end", kind: "window", frame: "none", width: WIDTH, height: HEIGHT, at: spot, props: { pane } }) });
  }

  close() {
    const { pane, overlay } = props() ?? {};
    if (!overlay) drop(pane); else if (shown.get(pane)?.id === overlay) shown.delete(pane);
  }

  button(t, id, icon, command, args) {
    return div()
      .id(id)
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(svg(`mods/pane/${icon}.svg`).size(14));
  }

  render(cx) {
    if (props()?.overlay) return button(cx);
    const pane = props()?.pane;
    const all = panes();
    const p = all.find(p => p.pane === pane);
    if (!p) return div();
    const base = theme();
    const background = p.program_background;
    const t = background ? programInk(base, background) : base;
    if (!checking() && shown.has(pane) !== Boolean(scrolledUp(p))) cx.timer.after(0, () => this.latest(panes().find(p => p.pane === pane)));
    // A program that sets no title leaves the terminal's address ("t16"): that isn't a name.
    const title = p.title && p.title !== p.terminal && !/^t\d+$/.test(p.title) ? p.title : null;
    const name = p.name || (p.mod && title && title[0].toUpperCase() + title.slice(1)) || ((p.program?.agent || p.program?.shell) && p.program.name) || title || p.program?.name || "terminal";
    const pic = icon(p.program, 14, p.focused ? t.foreground : t.dim);
    const st = p.status;
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .px(14)
      .gap(8)
      .items_center()
      .when(!background, el => el.bg(t.background))
      .text_size(12.5)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .on_size_change(() => { this.at = null; drop(pane); }) // changed by key: wait for the next move
      .on_window_mouse_move(e => {
        if (e.pressed_button) return;
        this.at = e.bounds;
        this.latest(panes().find(p => p.pane === pane));
      })
      .when(Boolean(pic), (el) => el.child(div().flex_none().opacity(p.focused || background ? 1 : 0.6).child(pic)))
      .child(div().flex_none().truncate().max_w(260).font_medium().text_color(p.focused ? t.foreground : t.muted).child(name))
      .when(p.zoomed, el => el.child(h_flex().id(`ph-zoomed-${pane}`).flex_none().h(20).px(7).gap(5).items_center().rounded(6)
        .bg(t.accent + "24").text_size(11).font_medium().text_color(t.accent).cursor_pointer()
        .hover(s => s.bg(t.accent + "38")).tooltip("Show all panes")
        .on_click((_e, cx) => { cx.stop_propagation(); run("pane.zoom", { pane }); })
        .child(svg("mods/pane/unzoom.svg").size(12))
        .child(`Zoomed · ${all.filter(o => o.tab === p.tab).length} panes`)))
      .child(div().flex_1().truncate().text_color(t.dim).child(p.branch ? `${folder(p.cwd)} · ${p.branch}` : folder(p.cwd)))
      .when(st === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(st === "blocked", el => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).child("Needs you")))
      .when(st === "done", el => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(this.hovered, el => el
        .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(this.button(t, `ph-x-${pane}`, "close", "pane.close", { pane })));
  }
}
