// Changed copy of Herdr's sheet-side (herdr-app 0.1.21, Apache-2.0).
// Workspaces with their threads. Worktrees sit under their checkout,
// grouped by machine when more than one is known. After a space's name, the repo
// its first terminal is in now, only where unusual: branch, ahead/behind. Threads (threads.js) sit under each. Click to
// switch, right-click for its menu, drag to reorder.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, machines, panes, run, openOverlay, exec, hc, shared, setShared, watchFolder, window, checking, layoutOptions, agents } from "herdr";
import { distros, harmless, NO_LFS, SETTINGS, wslPath } from "./folders.js";
import { anchor, arrange, FOLDERS, moveFolder, moveTo, prune, unanchor } from "./groups.js";
import { ThreadList, mark, urgent } from "./threads.js";

// Where a space is now: its first terminal's live folder, else where it was made.
// `ps`: panes(), read once by the caller (each read copies every pane).
export function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}

function spaceLocations(sp, ps) {
  const spaceByTab = new Map();
  const cwdBySpace = new Map();
  for (const s of sp) for (const tab of s.tabs ?? []) spaceByTab.set(tab.id, s.id);
  // Pane order decides the first live folder, even for a space with multiple tabs.
  for (const pane of ps) {
    const id = spaceByTab.get(pane.tab);
    if (id && pane.cwd && !cwdBySpace.has(id)) cwdBySpace.set(id, pane.cwd);
  }
  const locations = sp.map(s => {
    const machine = s.machine ?? null;
    const cwd = cwdBySpace.get(s.id) ?? s.folder;
    return { machine, cwd, key: JSON.stringify([machine, cwd]) };
  });
  return { spaceByTab, locations };
}
const RAIL_CELL = 32;
// A space's name and its git tail never shrink below this, so a short one ("api")
// stays readable instead of turning into an ellipsis next to a long branch.
const SIDE_MIN = 48;
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const base = (path) => path.replace(/\/+$/, "").split("/").pop();
// A repo's name from its git folder: the folder holding .git, a bare repo's own
// name, or the folder holding a hidden bare repo (<project>/.bare).
const repoName = (common) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
};
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;
// Places looked at together (two git runs each). All at once, a few hundred spaces
// run out of the app's open files (256 when started from the Dock on macOS) or
// past a machine core's 16 running execs, and those spaces wait for FALLBACK.
const AT_ONCE = 6;

// Both runs, finished: a place isn't done while one of its runs still holds a slot.
async function both(a, b) {
  const done = await Promise.allSettled([a, b]);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

export const PALETTE = [
  ["ansi6", "Cyan"], ["ansi3", "Yellow"], ["ansi4", "Blue"],
  ["ansi5", "Magenta"], ["ansi2", "Green"], ["ansi1", "Red"],
];
export const DEFAULT_COLOR = PALETTE[0][0];
// A colored square with the space's first letter, or its leading emoji. Theme colors can be
// too pale under a letter, so color names map to one strong color per hue, light and dark alike.
const STRONG = { ansi6: "#1b8a7e", ansi3: "#c8653a", ansi4: "#3f74d9", ansi5: "#7461e0", ansi2: "#2f8f55", ansi1: "#c24f84" };
const lettersOn = () => layoutOptions().space_marks === "letter";
// The color a space shows: the swatches in its menu use the same one.
export const markFill = (t, color) => lettersOn() && STRONG[color ?? DEFAULT_COLOR] || colorFill(t, color);
const luminance = hex => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const letterMark = (name, fill, size, text) => h_flex().size(size).flex_none().rounded(5).bg(fill)
  .items_center().justify_center().text_size(text).font_bold()
  // White on the strong colors; on a custom color, whichever of white or near-black reads better.
  .text_color(/^#[0-9a-f]{6}$/i.test(fill) && !Object.values(STRONG).includes(fill) && luminance(fill) > 0.18 ? "#1b1b1b" : "#ffffff")
  .child(EMOJI.exec(name)?.[0] ?? ([...name][0]?.toUpperCase() ?? "?"));

const colorFill = (t, color) => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)
  ? color : t[color ?? DEFAULT_COLOR] ?? t[DEFAULT_COLOR];

// Keep the whole leading emoji in the avatar (same rule in spaces and picker).
// Newer pictographs such as 🖥 may be drawn as emoji without VS16. A trailing
// selector, modifier or joiner can signal that we matched only part of a glyph.
const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;

// A space speaks up only when something in it needs you.
function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

function tone(t, status) {
  return t[status] ?? t.unknown;
}

// A WSL folder's own git: Windows' refuses repos there, as another user's.
// It runs unasked, so a stranger's folder must not have it start programs.
function git(words, { cwd, on, timeout }) {
  const args = ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-c", "diff.autoRefreshIndex=false", "-c", "safe.bareRepository=explicit", ...words];
  const wsl = !on && wslPath(cwd ?? "");
  return wsl ? exec("wsl.exe", ["-d", wsl.distro, "--cd", wsl.path, "--exec", "git", ...args], { timeout })
    : exec("git", args, { cwd, on, timeout });
}

async function distroRuns(distro) {
  const r = await exec("wsl.exe", ["-l", "--running", "-q"]);
  return r.code === 0 && distros(r.stdout).includes(distro);
}

export async function coreMachines() {
  const result = await hc(["machine", "ls", "--json"]);
  return result.code === 0 ? (JSON.parse(result.stdout).machines ?? []).filter(m => !m.temporary) : null;
}

// A worktree is indented only right under its checkout.
const section = list => {
  let above = null;
  return list.map(r => {
    if (!r.tree) above = r.g?.repo;
    return { ...r, tree: r.tree && r.g.repo === above };
  });
};
// This computer's workspaces outside folders: the sidebar's folders stand between them.
const looseOf = list => section(list.filter(r => !r.settled && r.folder < 0 && !r.w.machine)).map(r => ({ id: r.w.id, tree: r.tree }));

export class SpaceList {
  constructor(cx, persist) {
    this.persist = persist;
    this.threads = new ThreadList();
    try { this.closed = new Set(JSON.parse(localStorage.getItem("spaces.closed") ?? "[]")); } catch { this.closed = new Set(); }
    try { this.foldersClosed = new Set(JSON.parse(localStorage.getItem("folders.closed") ?? "[]")); } catch { this.foldersClosed = new Set(); }
    this.settledOpen = localStorage.getItem("settled.open") === "true";
    this.git = {}; // location key -> { name, branch, ahead, behind, repo, linked }, null: not a repo
    this.checked = {}; // location key -> when it was last looked at
    this.unsure = new Set(); // locations git couldn't answer for (a machine away)
    this.last = new Map(); // space -> the git of its last known place, shown until a new place is known
    this.dropped = 0; // when a workspace was last dropped
    this.counts = new Set(); // locations whose lines to count next
    this.pending = new Set(); // locations to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // space -> its location key at the last look
    this.watching = new Map(); // local repos' pending folder watches
    // Spaces made while this runs wait (at most a moment) for their git, so a
    // worktree appears under its repo instead of jumping there.
    this.shown = new Set(spaces().map((s) => s.id));
    this.born = {};
    this.pressed = null;
    this.over = null;
    this.activeAt = -1; // the active space's place among the list's children (headers and rows), -1 when not drawn
    this.machines = [];
    this.machinesLoaded = false;
    try {
      this.reconnecting = JSON.parse(localStorage.getItem("machines.reconnecting") ?? "{}");
      if (!this.reconnecting || typeof this.reconnecting !== "object" || Array.isArray(this.reconnecting)) this.reconnecting = {};
      for (const state of Object.values(this.reconnecting)) state.busy = false;
    } catch { this.reconnecting = {}; }
    try { this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]")); } catch { this.folded = new Set(); }
    if (checking()) return;
    this.refreshMachines(cx);
    cx.timer.every(15000, cx => { if (window()?.visible) this.refreshMachines(cx); });
    // The threads' ages.
    cx.timer.every(30000, cx => { if (window()?.visible && agents().length) cx.notify(); });
    // Refresh only when the refs could have changed (see `due`).
    cx.timer.every(250, cx => { if (window()?.visible) this.checkNew(cx); });
  }

  save(key, value) {
    if (this.persist) localStorage.setItem(key, JSON.stringify(value));
  }

  checkNew(cx) {
    const now = Date.now();
    const sp = spaces(), ms = machines();
    for (const s of sp) if (!this.shown.has(s.id)) this.born[s.id] ??= now;
    const due = this.due(now, sp, panes(), ms);
    if (due.size) this.refreshGit(due, cx);
    if (sp.some((s) => !this.shown.has(s.id)) || this.orderingDue(now, ms)) cx.notify();
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  due(now, sp, ps, ms) {
    // Moved there: what it knew of that place may be old.
    const { spaceByTab, locations } = spaceLocations(sp, ps);
    const at = Object.fromEntries(sp.map((s, i) => [s.id, locations[i].key]));
    const placeByKey = new Map();
    for (const loc of locations) if (loc.cwd) placeByKey.set(loc.key, loc.machine);
    const keys = new Set(placeByKey.keys());
    for (const k of Object.keys(this.git)) if (!keys.has(k)) {
      delete this.git[k];
      delete this.checked[k];
      this.unsure.delete(k);
    }
    const repos = new Set(Object.values(this.git).filter(Boolean).map((g) => g.repo));
    for (const [repo, pending] of this.watching) if (!repos.has(JSON.stringify([null, repo]))) {
      this.watching.delete(repo);
      pending.cancel();
    }
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const busy = {};
    for (const p of ps) {
      const space = spaceByTab.get(p.tab);
      if (!p.terminal || !space) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) this.sameRepo(at[space], keys).forEach((k) => due.add(k));
    }
    this.busy = busy;
    const returned = new Set();
    for (const m of ms) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) returned.add(m.name);
      this.ready[m.name] = ready;
    }
    const active = window()?.active;
    for (const [key, machine] of placeByKey) {
      if (returned.has(machine)) due.add(key);
      if (active && (this.git[key] || this.unsure.has(key)) && !this.folded.has(machine)
        && now - (this.checked[key] ?? 0) > FALLBACK) due.add(key);
    }
    return due;
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  refreshMachines(cx) {
    cx.spawn(async cx => {
      try {
        const known = await coreMachines();
        if (known) {
          this.machines = known;
          this.machinesLoaded = true;
          // Another version may have re-paired the machine while this store was inactive.
          let repaired = false;
          for (const machine of known) {
            if (machine.state !== "connected" || !Object.hasOwn(this.reconnecting, machine.name)) continue;
            if (this.reconnecting[machine.name].busy) continue;
            delete this.reconnecting[machine.name];
            repaired = true;
          }
          if (repaired) this.save("machines.reconnecting", this.reconnecting);
        }
      } catch {}
      cx.notify();
    });
  }

  rebuilt(machine) {
    return machine?.state === "unreachable" && /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "");
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = this.reconnecting[name] ??= { machine, removed: false };
    state.busy = true;
    state.error = null;
    this.save("machines.reconnecting", this.reconnecting);
    cx.notify();
    cx.spawn(async cx => {
      try {
        const ask = async args => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try { error = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          this.save("machines.reconnecting", this.reconnecting);
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        this.folded.delete(name);
        this.save("machines.folded", [...this.folded]);
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      this.save("machines.reconnecting", this.reconnecting);
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(AT_ONCE, keys.length) }, async () => {
          while (next < keys.length) await this.check(keys[next++], cx);
        }));
      }
      this.refreshing = false;
      cx.notify();
    });
  }

  // One place's git: branch, ahead/behind, its repo.
  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    try {
      const wsl = !on && wslPath(cwd);
      // A look at what is already known must not wake a distro that was shut down.
      if (wsl && this.git[key] !== undefined && !await distroRuns(wsl.distro)) return;
      // Ref-only reads avoid scanning the worktree or waking its index watch.
      // Two reads: a folder name may itself contain a newline.
      const [r, common] = await both(
        git(["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
        git(["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
      );
      if (r.code !== 0 || common.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again.
        if (!/not a git repository/i.test(r.code !== 0 ? r.stderr : common.stderr)) {
          this.unsure.add(key);
          this.git[key] ??= null;
        } else {
          this.git[key] = null;
          this.unsure.delete(key);
        }
        return;
      }
      // The repo's own .git folder names it; a worktree's top differs from it.
      const top = r.stdout.replace(/\n$/, ""), repo = common.stdout.replace(/\n$/, "");
      const safe = harmless(await git(SETTINGS, { cwd, on }));
      const [branch, counts] = await both(
        git(["symbolic-ref", "-q", "HEAD"], { cwd, on }),
        safe ? git(["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }) : { code: 1 },
      );
      const name = repoName(repo);
      const [ahead, behind] = counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
      const info = { name, branch: branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)", ahead, behind, repo: JSON.stringify([on, wsl ? `${wsl.distro}:${repo}` : repo]), linked: repo !== `${top}/.git` };
      info.lines = this.git[key]?.lines;
      this.git[key] = info;
      this.unsure.delete(key);
      if (!on && !wsl) this.watch(repo, cx);
      this.count(key, cx);
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  // Uncommitted lines, one place at a time: a slow diff holds up only the other counts.
  // LFS files are left out: diffing one runs its filter, which writes into .git, and
  // this repo's watch would ask for the next diff without end.
  count(key, cx) {
    this.counts.add(key);
    if (this.counting) return;
    this.counting = true;
    cx.spawn(async cx => {
      for (const k of this.counts) {
        this.counts.delete(k);
        const [on, cwd] = JSON.parse(k);
        if (!harmless(await git(SETTINGS, { cwd, on, timeout: 10000 }).catch(() => null))) continue;
        const diff = await git([...NO_LFS, "--no-optional-locks", "diff", "--no-ext-diff", "--no-textconv", "--ignore-submodules=dirty", "--shortstat", "HEAD", "--", ":/", ":(top,exclude,attr:filter=lfs)"],
          { cwd, on, timeout: 10000 }).catch(() => null);
        if (diff?.code !== 0 || !this.git[k]) continue;
        const lines = ["insertion", "deletion"].map(w => Number(new RegExp(`(\\d+) ${w}`).exec(diff.stdout)?.[1] ?? 0));
        if (String(lines) === String(this.git[k].lines)) continue;
        this.git[k].lines = lines;
        cx.notify();
      }
      this.counting = false;
    });
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    const pending = watchFolder(repo);
    this.watching.set(repo, pending);
    cx.spawn(async (cx) => {
      let current = pending;
      try {
        for (;;) {
          await current;
          if (this.watching.get(repo) !== current) return;
          const mine = JSON.stringify([null, repo]);
          const keys = Object.keys(this.git).filter((k) => this.git[k]?.repo === mine);
          if (!keys.length) break;
          this.refreshGit(keys, cx);
          current = watchFolder(repo);
          this.watching.set(repo, current);
        }
      } catch {}
      if (this.watching.get(repo) === current) this.watching.delete(repo);
    });
  }

  menu(w) {
    openOverlay({ mod: "workspaces", kind: "popup", width: 216, height: 340, props: { menu: "space", space: w.id, trees: this.treesOf(w.id) } });
  }

  // `folder`: a sidebar folder's id, or null for the main list.
  file(space, folder, beside) {
    const folders = shared(FOLDERS) ?? [], next = moveTo(folders, space, folder, beside);
    if (JSON.stringify(next) !== JSON.stringify(folders)) setShared(FOLDERS, next);
  }

  // The worktrees listed under a checkout: they go where it goes.
  treesOf(id) {
    const rest = (this.loose ?? []).slice((this.loose ?? []).findIndex(r => r.id === id) + 1), end = rest.findIndex(r => !r.tree);
    return rest.slice(0, end < 0 ? rest.length : end).map(r => r.id);
  }

  // What dropping the dragged folder on `target` would do; null: nothing, or no folder is dragged.
  folderMove(target) {
    return moveFolder(shared(FOLDERS) ?? [], this.pressed, target, this.loose ?? []);
  }

  orderingDue(now, ms) {
    return this.ordering && now - this.ordering.at >= 1000
      && this.ordering.machines.every(name => ms.some(m => m.name === name && m.layout === "ready"));
  }

  // Spaces as the list shows them: folders and loose ones as the person placed them, then the settled,
  // each worktree space under its main checkout's (and in its folder, unless it has its own).
  ordered(sp, ms) {
    const { locations } = spaceLocations(sp, panes());
    const now = Date.now();
    const list = sp.map((w, i) => {
      const key = locations[i].key;
      if (!this.shown.has(w.id) && (key in this.git || now - (this.born[w.id] ??= now) > 1500))
        this.shown.add(w.id);
      if (key in this.git && !this.unsure.has(key)) this.last.set(w.id, this.git[key]);
      return { w, i, g: this.last.get(w.id) ?? null };
    });
    const mains = new Set(list.filter((r) => r.g && !r.g.linked).map((r) => r.g.repo));
    const nested = (r) => r.g?.linked && mains.has(r.g.repo);
    const worktrees = new Map();
    for (const r of list) {
      if (!nested(r)) continue;
      if (!worktrees.has(r.g.repo)) worktrees.set(r.g.repo, []);
      worktrees.get(r.g.repo).push(r);
    }
    const folders = shared(FOLDERS) ?? [];
    const away = shared("workspaces.settled") ?? {};
    const filed = (r, tree, parent = -1) => {
      const own = folders.findIndex(f => f.spaces.includes(r.w.id));
      return { ...r, tree, folder: own < 0 ? parent : own, settled: Boolean(away[r.w.id]) };
    };
    const out = [];
    const placed = new Set(); // repos whose worktrees are listed (under the first of its spaces)
    for (const r of list) {
      if (nested(r)) continue;
      const main = filed(r, false);
      out.push(main);
      if (!r.g || r.g.linked || placed.has(r.g.repo)) continue;
      placed.add(r.g.repo);
      for (const k of worktrees.get(r.g.repo) ?? []) out.push(filed(k, true, main.folder));
    }
    // Within a machine only: space.move can't cross machines, so another order would never settle.
    const machineAt = new Map();
    for (const w of sp) if (!machineAt.has(w.machine ?? null)) machineAt.set(w.machine ?? null, machineAt.size);
    const loose = looseOf(out), places = new Map(arrange(folders, loose).map((u, i) => [u.row === undefined ? u.folder : loose[u.row].id, i]));
    const rank = r => r.settled ? out.length + folders.length : r.folder >= 0 ? (r.w.machine ? r.folder : places.get(r.folder)) : places.get(r.w.id) ?? folders.length;
    out.sort((a, b) => machineAt.get(a.w.machine ?? null) - machineAt.get(b.w.machine ?? null) || rank(a) - rank(b));
    // Simulate the batch so later indexes include earlier moves. An attempted
    // write can lose a sync conflict: allow the echo to settle before retrying.
    const order = sp.map(w => w.id);
    const target = out.map(r => r.w.id);
    const key = JSON.stringify([order, target, ms]);
    // Not while a place's git is still to come (its worktree may belong elsewhere), nor
    // right after a drop, whose own move is not in `sp` yet.
    const unsettled = this.unsettled = now - this.dropped < 500 || (now - this.dropped < 5000 && order.filter(id => this.before.includes(id)).join() === this.before.join()) || locations.some(l => l.cwd && !(l.key in this.git));
    if (order.every((id, i) => id === target[i])) {
      this.ordering = null;
    } else if (unsettled) {
      // Looked at again by the next redraw: refreshGit and the drop each ask for one.
    } else if (this.ordering?.key !== key || this.orderingDue(now, ms)) {
      const moved = new Set();
      this.ordering = { key, at: Date.now(), machines: [] };
      for (let i = 0; i < out.length; i++) {
        const from = order.indexOf(out[i].w.id);
        if (from === i) continue;
        run("space.move", { id: out[i].w.id, index: i + 1 });
        moved.add(out[i].w.machine ?? null);
        order.splice(i, 0, order.splice(from, 1)[0]);
      }
      this.ordering.machines = [...moved];
    }
    return out.filter(r => this.shown.has(r.w.id));
  }

  folderDrop(el, id) {
    return el
      .on_mouse_move((_e, cx) => {
        if (this.pressed === null || this.over === id) return;
        this.over = id;
        cx.notify();
      })
      .on_mouse_up("left", (_e, cx) => {
        if (this.pressed === null) return;
        const move = this.folderMove(id);
        if (move) setShared(FOLDERS, move.folders);
        else if (this.pressed !== id) this.file(this.pressed, id);
        this.pressed = this.over = null;
        cx.notify();
      });
  }

  folderHead(t, f, list, open, threads) {
    const hidden = open ? [] : list.filter(r => !r.w.active).map(r => threads.get(r.w.id).status);
    const status = urgent(hidden);
    const dropping = this.pressed !== null && this.over === f.id && this.pressed !== f.id && !this.folderMove(f.id);
    return this.folderDrop(h_flex().relative().id(`folder-${f.id}`), f.id).h(30).mb(3).px(8).gap(8).flex_none().items_center().rounded(7)
      .text_color(t.muted).hover(s => s.bg(t.hover)).cursor_pointer()
      .when(dropping, el => el.bg(t.selected).text_color(t.foreground))
      .when(this.pressed === f.id && this.over !== f.id, el => el.opacity(0.5))
      .on_mouse_down("left", () => { this.pressed = this.over = f.id; })
      .on_mouse_down("right", () => openOverlay({ mod: "workspaces", kind: "popup", width: 260, height: 100, props: { menu: "folder", folder: f.id } }))
      .on_click((_e, cx) => {
        if (open) this.foldersClosed.add(f.id); else this.foldersClosed.delete(f.id);
        this.save("folders.closed", [...this.foldersClosed]);
        cx.notify();
      })
      .child(svg("mods/workspace-chrome/folder.svg").size(14).flex_none())
      .child(div().min_w(0).truncate().font_medium().child(f.name))
      .child(div().flex_none().text_size(11).child(String(list.length))).child(div().flex_1())
      .when(Boolean(status) && status !== "idle", el => el.child(mark(t, status, true)))
      .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none());
  }

  settledHead(t, settled, threads) {
    const open = this.settledOpen;
    const needs = !open && settled.some(r => !r.w.active && threads.get(r.w.id).status === "blocked");
    return h_flex().id("settled").h(28).mt(8).px(8).gap(6).flex_none().items_center().rounded(7)
      .text_size(11.5).font_medium().text_color(t.muted).hover(s => s.bg(t.hover)).cursor_pointer()
      .on_click((_e, cx) => { this.settledOpen = !open; this.save("settled.open", !open); cx.notify(); })
      .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11))
      .child("Settled").child(String(settled.length)).child(div().flex_1())
      .when(needs, el => el.child(mark(t, "blocked", true)));
  }

  // The rows, under a header per machine once one isn't this computer.
  grouped(t, collapsed, sp, ms, colors) {
    const all = this.ordered(sp, ms);
    const settled = section(all.filter(r => r.settled));
    const rows = collapsed ? all : section(all.filter(r => !r.settled && r.folder < 0));
    const fromIndex = this.pressed === null ? -1 : sp.findIndex(s => s.id === this.pressed);
    const threads = this.threads.bySpace(t, all.map(r => r.w));
    const draw = r => {
      const fill = markFill(t, colors[r.w.id]);
      if (collapsed) return this.compact(r, t, fill);
      const mine = threads.get(r.w.id);
      const open = mine.count > 0 && !this.closed.has(r.w.id);
      return this.dropTarget(v_flex().id(`workspace-${r.w.id}`), r, t, fromIndex, sp).flex_none().mb(3).rounded(8)
        .when(r.w.active && open, el => el.bg(t.hover).pb(4))
        .child(this.row(r, t, fill, mine, open))
        .when(open, el => el.child(v_flex().ml(r.tree ? 37 : 15).mr(4).pl(6).border_l(1).border_color(t.border).children(mine.rows)));
    };
    const folders = collapsed ? [] : shared(FOLDERS) ?? [];
    const finish = main => {
      if (collapsed) return main;
      const items = [];
      let active = -1;
      // Folded, a section still shows the workspace you are in.
      const add = (head, list, open, indent) => {
        items.push(head);
        for (const r of section(open ? list : list.filter(r => r.w.active))) {
          if (r.w.active) active = items.length;
          items.push(draw(r).ml(indent));
        }
      };
      const move = this.over === null ? null : this.folderMove(this.over);
      const line = below => div().absolute().left(0).right(0).h(2).bg(t.accent).when(below, el => el.bottom(0)).when(!below, el => el.top(0));
      const putFolder = i => {
        const f = folders[i];
        const list = all.filter(r => !r.settled && r.folder === i);
        const open = !this.foldersClosed.has(f.id);
        add(this.folderHead(t, f, list, open, threads).when(Boolean(move) && !move.below && this.over === f.id, el => el.child(line(false))), list, open, 12);
        if (open && !list.length) items.push(this.folderDrop(div().relative().id(`folder-empty-${f.id}`), f.id).h(26).mb(3).ml(12).px(8).flex_none()
          .text_size(11.5).text_color(t.muted).child("Drag a workspace here"));
        if (move?.below && this.over === f.id) items.push(items.pop().child(line(true)));
      };
      const put = (from, to) => {
        if (this.activeAt >= from && this.activeAt < to) active = items.length + this.activeAt - from;
        items.push(...main.slice(from, to));
      };
      // `main` up to this computer's first row, then its rows with the folders between them.
      let next = 0;
      for (const u of arrange(folders, this.loose)) {
        if (u.row === undefined) putFolder(u.folder);
        else if (!local.folded) { put(next, local.at + u.row + 1); next = local.at + u.row + 1; }
      }
      put(next, main.length);
      if (settled.length) add(this.settledHead(t, settled, threads), settled, this.settledOpen, 0);
      this.activeAt = active;
      return items;
    };
    // Where the active space's row lands among the children this returns: the list scrolls by its direct
    // children, and machine headers, login notes and loading rows count too.
    this.activeAt = -1;
    this.loose = looseOf(all);
    // Only at rest: until a drop's own move has come back, the rows stand where they were.
    if (this.persist && !this.ordering && !this.unsettled) {
      const known = shared(FOLDERS) ?? [], next = anchor(known, this.loose, all.filter(r => r.folder >= 0 || r.settled).map(r => r.w.id));
      if (next !== known) setShared(FOLDERS, next);
    }
    const local = { at: 0, folded: false }; // where this computer's rows are in what `finish` gets
    let before = 0;
    const remote = [...new Set([...rows.map(r => r.w.machine).filter(Boolean), ...this.machines.map(m => m.name), ...Object.keys(this.reconnecting)])].sort();
    const loading = m => {
      const layout = ms.find(k => k.name === m)?.layout;
      return layout === "loading" || (!layout && this.machines.some(k => k.name === m && k.state === "connected"))
        || sp.some(s => (s.machine ?? null) === m && !this.shown.has(s.id));
    };
    const loadingRow = m => h_flex().id(`machine-loading-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).items_center().when(collapsed, el => el.justify_center()).text_size(12).text_color(t.dim).child(collapsed ? "…" : "Loading…");
    if (!remote.length) {
      if (loading(null) && !all.length) return [loadingRow(null)];
      this.activeAt = rows.findIndex(r => r.w.active);
      return finish(rows.map(draw));
    }
    const machineNames = [null, ...remote];
    return finish(machineNames.flatMap((m) => {
      const mine = rows.filter((r) => (r.w.machine ?? null) === m);
      const repair = this.reconnecting[m];
      const machine = this.machines.find(k => k.name === m) ?? repair?.machine;
      const connected = !m || machine?.state === "connected";
      const rebuilt = this.rebuilt(machine) || !!repair;
      const login = machine?.state === "needs_login" ? `hc machine login ${m}` : null;
      const folded = this.folded.has(m);
      const icon = svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).size(13).flex_none();
      const badge = div().absolute().right(-3).bottom(-2).size(6).rounded(3).border_1().border_color(t.chrome).bg(connected ? t.ansi2 : t.dim);
      const head = h_flex().id(`machine-${m ?? "local"}`).h(26).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().text_size(11).text_color(t.dim)
        .when(collapsed, el => el.mt(4).w(RAIL_CELL).justify_center().rounded(6).tooltip(login ? `${m} needs a login: run ${login}. Click for Copy.` : m ? `${m} · ${connected ? "connected" : (machine?.state ?? "asleep").replace(/_/g, " ")}` : "This computer"))
        .cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => {
          if (collapsed && login) { run("app.settings", { section: "machines" }); return; }
          folded ? this.folded.delete(m) : this.folded.add(m);
          this.save("machines.folded", [...this.folded]);
          cx.notify();
        })
        .when(machine?.keeps_running_after_logout === false, el => el.child(div().id(`machine-logout-${m}`)
          .flex_none().text_color(t.blocked).tooltip("Agents stop when you disconnect. Click for the fix.")
          .on_click((_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "machine-add", kind: "dialog", width: 560 }); }).child("⚠")))
        .when(!collapsed, el => el.child(icon))
        .when(collapsed, el => el.child(div().relative().flex_none().child(icon).when(Boolean(m), el => el.child(badge))))
        .when(!collapsed, el => el.child(div().flex_1().truncate().child(m ?? "This computer"))
          .when(!connected && !rebuilt && !login, el => el.child(div().flex_none().child((machine?.state ?? "asleep").replace(/_/g, " "))))
          .when(rebuilt, el => el.child(h_flex().flex_none().gap(3).items_center()
            .child(div().max_w(140).truncate().child(repair?.error || "rebuilt ·"))
            .child(div().id(`machine-connect-${m}`).text_color(repair?.error ? t.blocked : t.muted)
              .hover(s => s.text_color(t.foreground))
              .tooltip(repair?.error || "This machine was rebuilt or replaced. Click to connect to the new one.")
              .on_click((_e, cx) => { cx.stop_propagation(); this.reconnect(machine, cx); })
              .child(repair?.busy ? "Connecting…" : "Connect"))))
          .when(connected, el => el.child(div().id(`machine-add-${m ?? "local"}`).flex_none().px(4).rounded(4).hover(s => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: m ?? "" }); }).child("+")))
          .child(div().size(6).rounded(3).flex_none().bg(connected ? t.ansi2 : t.dim))
          .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none()));
      const empty = h_flex().id(`machine-new-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(7)
        .text_size(12).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => run("space.new", { machine: m ?? "" }))
        .when(collapsed, el => el.w(RAIL_CELL).rounded(6).justify_center().tooltip(`New space on ${m ?? "this computer"}`)
          .child(h_flex().size(18).rounded(5).border_1().border_color(t.dim).items_center().justify_center()
            .child(svg("mods/workspace-chrome/plus.svg").size(10))))
        .when(!collapsed, el => el.child(svg("mods/workspace-chrome/plus.svg").size(12)).child("New space there"));
      if (!collapsed && rebuilt) { before += 1; return [head]; }
      const cell = collapsed ? railCell : (el) => el;
      const guidance = !collapsed && login ? [v_flex().px(8).pb(6).gap(3).flex_none()
        .child(div().text_size(11).text_color(t.blocked).child("needs a login: run"))
        .child(h_flex().gap(5).items_center()
          .child(div().flex_1().min_w(0).truncate().tooltip(login).text_size(11).text_color(t.muted).child(login))
          .child(div().id(`machine-login-copy-${m}`).flex_none().px(5).py(2).rounded(4)
            .text_size(11).text_color(t.foreground).bg(t.raised).cursor_pointer().hover(s => s.bg(t.hover))
            .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(login); this.copiedLogin = login; cx.notify(); })
            .child(this.copiedLogin === login ? "Copied" : "Copy")))] : [];
      const items = [cell(head), ...guidance, ...(folded ? [] : mine.length ? mine.map(draw) : [loading(m) ? loadingRow(m) : cell(empty)])];
      if (!m) Object.assign(local, { at: before + 1 + guidance.length, folded });
      const first = folded ? -1 : mine.findIndex(r => r.w.active);
      if (first >= 0) this.activeAt = before + 1 + guidance.length + first;
      before += items.length;
      return items;
    }));
  }

  // Under the name, only when there is something to say: a branch other than
  // main/master, uncommitted lines, commits ahead or behind.
  gitLine(g, name, t) {
    const [added, removed] = g.lines ?? [0, 0];
    const usual = g.branch === "main" || g.branch === "master" || g.branch.toLowerCase() === name.toLowerCase();
    if (usual && !added && !removed && !g.ahead && !g.behind) return null;
    const part = (text, color) => div().flex_none().text_color(color).child(text);
    return h_flex().id(`git-${g.repo}-${name}`).h(16).gap(6).items_center().text_size(11.5).text_color(t.muted)
      .tooltip(`${g.name} · ${g.branch}`)
      .child(div().min_w(0).truncate().child(g.branch))
      .when(added > 0, el => el.child(part(`+${added}`, t.ansi2)))
      .when(removed > 0, el => el.child(part(`\u2212${removed}`, t.ansi1)))
      .when(g.ahead > 0, el => el.child(part(`\u2191${g.ahead}`, t.muted)))
      .when(g.behind > 0, el => el.child(part(`\u2193${g.behind}`, t.muted)));
  }

  // A dragged workspace can be dropped anywhere on another, its threads included.
  dropTarget(el, { w, i, folder: at, settled }, t, fromIndex, sp) {
    const folder = (shared(FOLDERS) ?? [])[at]?.id ?? null;
    const below = (this.over === w.id && this.folderMove(w.id))?.below ?? fromIndex < i;
    return el.relative()
      .when(this.pressed !== null && this.over === w.id && this.pressed !== w.id, (el) => el.child(
        div().absolute().left(0).right(0).h(2).bg(t.accent)
          .when(below, line => line.bottom(0))
          .when(!below, line => line.top(0)),
      ))
      .on_mouse_move((_e, cx) => {
        if (this.pressed === null) return;
        const source = sp.find(s => s.id === this.pressed);
        const over = source ? (source.machine ?? null) === (w.machine ?? null) ? w.id : null
          : settled ? null : folder ?? this.folderMove(w.id)?.at ?? null; // a folder is dragged
        if (this.over !== over) {
          this.over = over;
          cx.notify();
        }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.pressed;
        const over = this.over;
        const move = over === null ? null : this.folderMove(over);
        if (move) setShared(FOLDERS, move.folders);
        this.pressed = null;
        this.over = null;
        if (!move && from !== null && over === w.id && from !== w.id) {
          this.dropped = Date.now();
          this.before = spaces().map(s => s.id).filter(id => id === from || id === w.id);
          const index = spaces().findIndex(s => s.id === w.id);
          if (index !== -1) run("space.move", { id: from, index: index + 1 });
          if (!settled) this.file(from, folder, w.id);
          else setShared(FOLDERS, unanchor(shared(FOLDERS) ?? [], [from, ...this.treesOf(from)]));
          cx.timer.after(600, cx => cx.notify());
          cx.timer.after(5100, cx => cx.notify()); // should no other order have come back
        } else if (from === w.id) run("space.select", { id: w.id });
        cx.notify();
      });
  }

  row({ w, g, tree }, t, fill, threads, open) {
    const line = g && this.gitLine(g, w.name, t);
    const on = w.active;
    const emoji = EMOJI.exec(w.name)?.[0];
    const letters = lettersOn();
    return v_flex()
      .relative()
      .id(`space-${w.id}`)
      .px(8)
      .h(line ? 46 : 30)
      .flex_none()
      .justify_center()
      .rounded(7)
      .when(on && !open, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .when(this.pressed === w.id && this.over !== w.id, (el) => el.opacity(0.5))
      .on_mouse_down("left", () => {
        this.pressed = w.id;
        this.over = w.id;
      })
      .on_mouse_down("right", () => this.menu(w))
      .child(
        h_flex()
          .gap(9)
          .items_center()
          .when(Boolean(tree), el => el.pl(22).child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)))
          .when(!tree && letters, el => el.child(letterMark(w.name, fill, 18, 10.5)))
          .when(!tree && !letters, el => el.child(h_flex().w(15).flex_none().items_center().justify_center()
            .child(emoji ? div().text_size(13).child(emoji) : div().size(9).rounded(3).bg(fill))))
          .child(div().flex_initial().min_w(SIDE_MIN).truncate().font_medium().text_color(on || threads.count ? t.foreground : t.muted).child(emoji && !tree ? w.name.slice(emoji.length).trimStart() : w.name))
          .child(div().flex_1())
          .when(threads.count > 0, el => el
            .when(!open && Boolean(threads.status) && threads.status !== "idle", e => e.child(mark(t, threads.status, true)))
            .child(h_flex().id(`fold-${w.id}`).h(22).px(5).gap(3).rounded(5).flex_none().items_center().text_size(11).text_color(t.muted)
              .cursor_pointer().hover(s => s.bg(t.selected).text_color(t.foreground)).tooltip(open ? "Hide threads" : "Show threads")
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .on_click((_e, cx) => {
                if (open) this.closed.add(w.id); else this.closed.delete(w.id);
                this.save("spaces.closed", [...this.closed]);
                cx.notify();
              })
              .when(!open, e => e.child(String(threads.count)))
              .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11)))),
      )
      .when(Boolean(line), el => el.child(line.pl(tree ? 46 : 24)));
  }

  compact({ w }, t, fill) {
    const emoji = EMOJI.exec(w.name)?.[0];
    return railCell(h_flex()
      .id(`space-${w.id}`)
      .relative()
      .w(RAIL_CELL)
      .h(26)
      .rounded(6)
      .justify_center()
      .items_center()
      .when(w.active, (el) => el.bg(t.selected))
      .when(!w.active, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => run("space.select", { id: w.id }))
      .on_mouse_down("right", () => this.menu(w))
      .tooltip(w.name)
      // The same mark as the open list (the color dot a size up), so a folded space is still recognised.
      .child(lettersOn() ? letterMark(w.name, fill, 18, 10.5)
        : emoji ? div().text_size(14).child(emoji)
        : div().size(12).rounded(4).bg(fill).opacity(w.active ? 1 : 0.75))
      .child(div().absolute().right(2).text_size(10).text_color(tone(t, w.status)).child(glyph(w.status))));
  }

  rows(t, collapsed, sp) {
    const ms = machines();
    const colors = { ...(shared("space.colors") ?? {}) };
    let changed = false;
    // Absent spaces can be on a machine whose layout has not loaded yet.
    if (sp.length && this.machinesLoaded && ms.length && ms.every(m => m.layout === "ready")
      && this.machines.every(m => m.state === "connected" && ms.some(slot => slot.name === m.name))) {
      const ids = new Set(sp.map(p => p.id));
      for (const id of Object.keys(colors)) {
        if (ids.has(id)) continue;
        delete colors[id];
        changed = true;
      }
      const folders = shared(FOLDERS) ?? [], kept = prune(folders, ids);
      if (kept !== folders) setShared(FOLDERS, kept);
      const away = Object.entries(shared("workspaces.settled") ?? {}), still = away.filter(([id]) => ids.has(id));
      if (still.length < away.length) setShared("workspaces.settled", Object.fromEntries(still));
    }
    const counts = new Map(PALETTE.map(([token]) => [token, 0]));
    for (const color of Object.values(colors)) if (counts.has(color)) counts.set(color, counts.get(color) + 1);
    for (const p of sp) {
      if (colors[p.id] || p.name === "~") continue;
      let color = DEFAULT_COLOR;
      for (const [token, count] of counts) if (count < counts.get(color)) color = token;
      colors[p.id] = color;
      counts.set(color, counts.get(color) + 1);
      changed = true;
    }
    if (changed) setShared("space.colors", colors);
    return this.grouped(t, collapsed, sp, ms, colors);
  }
}
