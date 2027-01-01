// Changed copy of Herdr's sheet-side (herdr-app 0.1.21, Apache-2.0).
// The threads of each workspace: its agents, their helpers, and its other terminals.
import { div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, focused, layoutOptions, panes, run, setAgentOrder, terminals } from "herdr";

const rank = { blocked: 4, done: 3, working: 2, idle: 1 };
export const urgent = list => list.reduce((top, s) => (rank[s] ?? 0) > (rank[top] ?? 0) ? s : top, null);

// A title without the spinner or symbol a program puts in front of it.
const clean = s => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();
const isPath = s => /^[~/]|^[A-Za-z]:\\/.test((s ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));

function titleOf(p, tab, alone, space) {
  if (p.name) return p.name;
  if (tab.named && alone) return tab.name;
  const program = p.program?.name;
  const live = clean(p.title);
  if (!p.program?.shell && live && live !== program && live !== p.terminal && !isPath(p.title) && !live.includes("@")) return live;
  const folder = (p.cwd ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();
  return p.program?.agent || !folder || folder === space.name ? program || p.terminal : `${program || p.terminal} · ${folder}`;
}

function age(since) {
  const minutes = Math.floor((Date.now() - since) / 60000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}

function appIcon(program, t) {
  const slot = h_flex().w(15).flex_none().items_center().justify_center();
  if (!program?.icon) return slot.child(svg("mods/workspace-chrome/terminal.svg").size(13).text_color(t.dim));
  return slot.child(program.tint ? svg(program.icon).size(13).text_color(t.muted) : image(program.icon).size(14));
}

export function mark(t, status, compact = false) {
  if (status === "blocked") return h_flex().h(18).px(compact ? 5 : 6).flex_none().items_center().justify_center().rounded(5)
    .bg(t.blocked + "26").text_color(t.blocked).text_size(10.5).font_semibold().child(compact ? "!" : "Needs you");
  const slot = h_flex().w(14).flex_none().items_center().justify_center();
  if (status === "working") return slot.child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.working).spin(900));
  if (status === "done") return slot.child(div().size(7).rounded_full().bg(t.done));
  return status === "idle" ? slot.child(div().size(7).rounded_full().border(1.5).border_color(t.idle ?? t.dim)) : slot;
}

function readChoices() {
  try {
    const value = JSON.parse(localStorage.getItem("helpers.folded") ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

export class ThreadList {
  // Space id -> { rows, count, status }, for every space, in the order the list shows them.
  bySpace(t, ordered) {
    const byAddress = new Map(agents().map(a => [a.address, a]));
    const byTab = new Map();
    for (const p of panes()) if (p.terminal) byTab.set(p.tab, [...(byTab.get(p.tab) ?? []), p]);
    const paned = new Set(panes().map(p => p.terminal));
    const families = new Map();
    for (const k of terminals()) if (k.parent && k.state === "live") families.set(k.parent, [...(families.get(k.parent) ?? []), k]);
    const helpers = (parent, depth = 0) => (families.get(parent) ?? []).flatMap(k => [
      { k, depth, status: byAddress.get(k.address)?.status ?? (k.status === "error" ? "blocked" : k.status === "done" ? "idle" : k.status) },
      ...helpers(k.address, depth + 1)]);
    const choices = readChoices();
    const shown = focused()?.terminal;
    const order = [];
    const out = new Map();
    for (const space of ordered) {
      const all = space.tabs.flatMap(tab => (byTab.get(tab.id) ?? []).map((p, _i, tabPanes) => ({ p, tab, alone: tabPanes.length === 1 })));
      // A helper with a pane of its own is listed under its parent only.
      const nested = new Set(all.flatMap(({ p }) => helpers(p.terminal).map(h => h.k.address)));
      const list = all.filter(({ p }) => !nested.has(p.terminal));
      // One plain shell is the workspace itself, not a thread worth a second row.
      const plain = list.length === 1 && (list[0].p.program?.shell || list[0].p.program?.name === "wsl") && !byAddress.has(list[0].p.terminal) && !families.has(list[0].p.terminal);
      const states = [];
      const rows = (plain ? [] : list).flatMap(({ p, tab, alone }) => {
        const agent = byAddress.get(p.terminal);
        const kids = helpers(p.terminal);
        const forced = kids.some(k => k.status === "blocked");
        const folded = !forced && (choices[p.terminal] ?? layoutOptions().helpers === "folded");
        if (agent) order.push(p.terminal);
        states.push(agent?.status, ...kids.map(k => k.status));
        return [this.row(t, p, agent, titleOf(p, tab, alone, space), kids, folded, forced),
          ...(folded ? [] : kids.map(kid => this.helper(t, p, kid, paned, shown)))];
      });
      out.set(space.id, { rows, count: plain ? 0 : list.length, status: urgent(states) });
    }
    setAgentOrder(order);
    return out;
  }

  row(t, p, agent, title, kids, folded, forced) {
    const quiet = !agent || agent.status === "idle";
    return h_flex().id(`thread-${p.pane}`).h(28).px(7).gap(7).rounded(7).flex_none().items_center()
      .when(p.focused, el => el.bg(t.selected)).hover(s => s.bg(t.selected)).cursor_pointer()
      .tooltip([title, p.cwd].filter(Boolean).join("\n"))
      .on_click(() => run("pane.focus", { pane: p.pane }))
      .child(appIcon(p.program, t))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(quiet && !p.focused ? t.muted : t.foreground).child(title))
      .when(kids.length > 0, el => el.child(h_flex().id(`helpers-${p.pane}`).h(20).px(4).gap(2).rounded(5).flex_none().items_center()
        .text_size(11).text_color(t.muted)
        .when(!forced, btn => btn.cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
          .tooltip(folded ? "Show helpers" : "Hide helpers")
          .on_click((_e, cx) => {
            cx.stop_propagation();
            localStorage.setItem("helpers.folded", JSON.stringify({ ...readChoices(), [p.terminal]: !folded }));
            cx.notify();
          }))
        .child(String(kids.length)).child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11))))
      .when(Boolean(agent?.since) && agent.status !== "blocked", el => el.child(div().flex_none().text_size(11).text_color(t.muted).child(age(agent.since))))
      .when(Boolean(agent), el => el.child(mark(t, agent.status)));
  }

  helper(t, p, { k, depth, status }, paned, shown) {
    return h_flex().id(`helper-${p.pane}-${k.address}`).h(25).pl(21 + depth * 12).pr(7).gap(7).rounded(7).flex_none().items_center()
      .when(k.address === shown, el => el.bg(t.selected)).hover(s => s.bg(t.selected)).cursor_pointer()
      .on_click(() => run(paned.has(k.address) ? "pane.focus" : "terminal.peek", { terminal: k.address }))
      .child(appIcon(k.program, t))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(k.name || k.template || k.program?.name || k.address))
      .child(mark(t, status, true));
  }
}
