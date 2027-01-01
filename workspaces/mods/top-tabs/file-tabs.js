// The tabs of a viewer's files, for the pane itself and for the window's top row. The same file stands in the mods viewer and top-tabs.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, run, setShared, settings, shared } from "herdr";

export const TAB_HEIGHT = 35;
const parts = path => path.split(/[\\/]/);
const plain = path => path.replace(/\\/g, "/").toLowerCase();
const stop = (_e, cx) => cx.stop_propagation();

// What a tab's viewer holds: { files, path: the one shown, line, column, close: one to close, at }, or null.
export const opened = tab => { const e = shared("viewer.open")?.[tab]; return e?.path ? { ...e, files: e.files ?? [e.path] } : null; };

// Asks the viewer of `tab` for something; a new `at` makes it look.
export function ask(tab, more) {
  const all = shared("viewer.open") ?? {}, was = opened(tab);
  setShared("viewer.open", { ...all, [tab]: { files: was?.files ?? [], path: was?.path ?? null, line: null, column: null, ...more, at: Math.max(Date.now(), (was?.at ?? 0) + 1) } });
}

// Files of one name are told apart by their folder.
export const labels = files => files.map(path => {
  const name = parts(path).at(-1);
  return { name, folder: files.filter(f => parts(f).at(-1).toLowerCase() === name.toLowerCase()).length > 1 ? parts(path).at(-2) ?? "" : "" };
});

// Which of `widths` are out of sight, at least partly, on each side; the nearest first. None if all fit into `room`, the
// strip without its "more" buttons: or a button would take the very room that keeps it there.
export function hidden(widths, offset, view, room = view) {
  const left = [], right = [];
  let x = 0;
  if (view > 0 && widths.reduce((sum, w) => sum + w, 0) > room + 1) widths.forEach((w, i) => { if (x < offset - 1) left.unshift(i); else if (x + w > offset + view + 1) right.push(i); x += w; });
  return { left, right };
}

// Where things are is known only after they were drawn.
function measure(strip, cx) {
  strip.measuring ??= cx.timer.after(30, cx => {
    strip.measuring = null;
    const next = hidden(strip.widths, strip.scroll.offset().x, strip.scroll.viewport_size().width, strip.room);
    if (JSON.stringify(next) !== JSON.stringify(strip.out)) { strip.out = next; cx.notify(); }
  });
}

// `strip`: { scroll }, kept by the caller.
export function fileTabs(t, tab, strip, cx) {
  const { files, path: shown, at } = opened(tab), unsaved = new Set(Object.entries(shared("viewer.drafts") ?? {}).filter(([, by]) => by[tab]).map(([path]) => plain(path))), names = labels(files);
  const reveal = () => strip.scroll.scroll_to_item(Math.max(0, files.indexOf(shown)));
  strip.widths = files.map((_f, i) => strip.widths?.[i] ?? 0);
  strip.out ??= { left: [], right: [] };
  if (strip.at !== at) { Object.assign(strip, { at, free: false }); reveal(); measure(strip, cx); } // `free`: scrolled by hand since
  // Too narrow for "more" buttons: then the wheel has to do. A tab is never wider than what shows of the strip.
  const roomy = strip.room >= 200, most = strip.room ? Math.max(60, strip.room - (roomy ? 100 : 0) - 18) : 300;
  const [left, right] = [strip.out.left, strip.out.right].map(side => roomy ? side.filter(i => i < files.length) : []);
  // How many are out of sight on that side; a click goes on by what fits.
  const more = (side, out, to) => h_flex().id(`file-more-${side}`).h(22).mb(6).mx(6).px(7).flex_none().items_center().rounded(11).text_size(11.5).font_medium().cursor_pointer()
    .bg(t.raised).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).accessibility_label(`${out.length} more files`).tooltip(out.map(i => names[i].name).slice(0, 12).join(", "))
    .on_mouse_down("left", stop).on_click((_e, cx) => { strip.free = true; strip.scroll.scroll_to_item(Math.max(0, Math.min(files.length - 1, to))); measure(strip, cx); cx.notify(); })
    .child(side === "left" ? `‹ ${out.length}` : `${out.length} ›`);
  const fit = Math.max(1, files.length - left.length - right.length - 1); // one less: a second button may take its room
  const pick = more => { ask(tab, more); const pane = panes().find(p => p.mod === "viewer" && p.tab === tab)?.pane; if (pane) run("pane.focus", { pane }); };
  const foot = side => svg(`mods/sheet-tabs/foot-${side}.svg`).size(9).absolute().bottom(0).text_color(t.background);
  const list = h_flex().id("file-tabs").flex_initial().min_w(0).h_full().items_end().overflow_x_scroll().track_scroll(strip.scroll)
    .on_size_change((_size, cx) => { if (!strip.free) reveal(); measure(strip, cx); cx.notify(); })
    .on_scroll_wheel((_e, cx) => { strip.free = true; measure(strip, cx); }).children(files.map((path, i) => {
    const active = path === shown, { name, folder } = names[i];
    return h_flex().id(`file-slot-${i}`).relative().h(TAB_HEIGHT).items_start().flex_none().when(active, el => el.px(9))
      .on_size_change((size, cx) => { strip.widths[i] = size.width / (settings().zoom ?? 1); if (!strip.free) reveal(); measure(strip, cx); cx.notify(); })
      .child(h_flex().id(`file-tab-${i}`).h(TAB_HEIGHT).max_w(most).px(13).gap(7).rounded_t(9).items_center().flex_none().text_size(12.5).cursor_pointer()
        .text_color(active ? t.foreground : t.muted).when(active, el => el.bg(t.background).font_medium()).when(!active, el => el.hover(s => s.bg(t.hover)))
        .tooltip(path).accessibility_label(name)
        .on_mouse_down("left", stop).on_mouse_down("middle", stop).on_mouse_up("middle", () => pick({ close: path }))
        .on_click(() => pick({ path }))
        .child(div().min_w(0).max_w(170).truncate().child(name))
        .when(Boolean(folder), el => el.child(div().min_w(0).max_w(90).truncate().text_size(11.5).text_color(t.muted).child(folder)))
        .when(unsaved.has(plain(path)), el => el.child(div().id(`file-unsaved-${i}`).size(6).rounded(3).flex_none().bg(t.accent).tooltip("Unsaved")))
        .child(div().id(`file-close-${i}`).flex_none().text_color(t.dim).hover(s => s.text_color(t.foreground)).accessibility_label(`Close ${name}`).tooltip("Close")
          .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); pick({ close: path }); }).child(svg("mods/pane/close.svg").size(12))))
      .when(active, el => el.child(foot("left").left(0)).child(foot("right").right(0)));
  }));
  return h_flex().id("file-strip").w_full().min_w(0).h_full().items_end()
    .on_size_change((size, cx) => { strip.room = size.width / (settings().zoom ?? 1); measure(strip, cx); cx.notify(); })
    .when(left.length > 0, el => el.child(more("left", left, left[0] - fit + 1))).child(list).when(right.length > 0, el => el.child(more("right", right, right[0] + fit - 1)));
}
