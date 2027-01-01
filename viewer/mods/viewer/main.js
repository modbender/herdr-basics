// A tab's viewer pane: pictures, and text files to edit; Markdown is shown formatted first. Which files, and which of them is
// shown, stands in shared "viewer.open" by tab (file-tabs.js). A pane reopened after a restart finds its files there again.
import { View, div, image } from "gpui-kit";
import { h_flex, v_flex, Editor, EditorState, ScrollHandle } from "gpui-base";
import { checking, exec, focused, layout, nextCommand, panes, props, readTextFile, run, setShared, settings, shared, theme, window, writeTextFile } from "herdr";
import { ask, fileTabs, opened, TAB_HEIGHT } from "./file-tabs.js";
import { handleLink } from "./link.js";
import { Page } from "./page.js";
import { copyPicture, dropCopies, dropCopy, findFile, isNewer } from "./picture.js";
import { explorerSplits, extension, fileName, folderOf, isMarkdown, isPicture, nestsDeep, offsetOf, same, tooBig, unpack } from "./text.js";

const LANG = { js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "javascript", ts: "typescript", tsx: "tsx", py: "python", rs: "rust",
  sh: "bash", ps1: "powershell", md: "markdown", yml: "yaml", h: "cpp", hpp: "cpp", cc: "cpp", cs: "csharp", rb: "ruby", uproject: "json", uplugin: "json" };
// { path: { tab: { disk, text } } }: edits not saved yet. Shared, because localStorage belongs to one tab.
const DRAFTS = "viewer.drafts";
// What belongs to one file, and is put by while another is shown.
const OWN = ["path", "code", "page", "asset", "reading", "locked", "disk", "text", "now", "back", "problem", "conflict", "unformatted"];
// Does the window's top row show the files' tabs?
const inTopRow = node => !node?.hidden && (node?.content?.mod === "top-tabs" || Boolean(node?.children?.some(inTopRow)));

export default class Viewer extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.views = []; // the files not shown now
    this.strip = { scroll: ScrollHandle.new() };
    if (checking()) return;
    this.ready = dropCopies(props()?.tab); // left over by a crash
    cx.timer.every(2000, cx => { if (window()?.visible && focused()?.tab === props()?.tab) this.follow(cx); });
    cx.spawn(async cx => {
      for (;;) {
        const command = await nextCommand();
        if (command === "focus") this.takeKeys();
        if (command === "save") this.save(cx);
      }
    });
  }

  async close() {
    this.keepDraft();
    for (const view of [this, ...this.views]) { view.page?.close(); view.code?.release(); }
    this.strip.scroll.release();
    await dropCopies(props()?.tab);
  }

  get dirty() { return Boolean(this.code) && !this.locked && this.now !== this.text; }

  // Whose draft of a file this pane may take: its own, else one whose pane is closed.
  draftTab(path) {
    const drafts = shared(DRAFTS)?.[path] ?? {}, own = props()?.tab;
    if (drafts[own]) return own;
    const live = new Set(panes().filter(p => p.mod === "viewer").map(p => p.tab));
    return live.has(own) ? Object.keys(drafts).find(tab => !live.has(tab)) : undefined;
  }

  // Replaces the draft of `tab` for `path` with this pane's, or removes it.
  putDraft(path, tab, draft) {
    const all = shared(DRAFTS) ?? {}, { [path]: here = {}, ...files } = all, { [tab]: _old, ...tabs } = here;
    if (draft) tabs[props()?.tab] = draft;
    setShared(DRAFTS, Object.keys(tabs).length ? { ...files, [path]: tabs } : files);
  }

  keepDraft() {
    if (!this.code || this.locked) return;
    const own = props()?.tab;
    if (this.dirty) this.putDraft(this.path, own, { disk: this.disk, text: this.now });
    else if (shared(DRAFTS)?.[this.path]?.[own]) this.putDraft(this.path, own, null);
  }

  // Formatted text takes no typing: the hidden editor must not get the keys.
  takeKeys() { (this.reading ? this.handle : this.code ?? this.handle).focus(); }

  // Shows a file as it was left, or reads it. Not during a save, which needs its file to stay: render asks again.
  open(target, cx) {
    if (this.busy) { this.seen = null; return; }
    if (!same(target.path, this.closing)) this.closing = null;
    if (same(target.path, this.path) && this.code) return this.goTo(target);
    if (same(target.path, this.path) && this.asset) return this.renew(target, cx);
    if (!same(target.path, this.path)) this.putBy();
    const i = this.views.findIndex(v => same(v.path, target.path));
    if (i < 0) return this.load(target, cx);
    this.job = {};
    Object.assign(this, this.views.splice(i, 1)[0]);
    this.goTo(target);
    if (this.asset) this.renew(target, cx); else this.follow(cx);
  }

  putBy() {
    this.keepDraft();
    if (this.code || this.asset) this.views.push(Object.fromEntries(OWN.map(k => [k, this[k]])));
    else this.page?.close();
    for (const k of OWN) this[k] = null;
    this.job = null;
  }

  // The picture again, if it was made anew meanwhile.
  renew(target, cx) {
    const { asset, path } = this;
    cx.spawn(async cx => { if (await isNewer(path, asset).catch(() => false) && this.asset === asset) this.load(target, cx); });
  }

  // Closes a file; one with unsaved text is shown first, and asks.
  shut(path, cx) {
    if (this.busy) { this.seen = null; return; }
    if (same(path, this.path) && this.code ? this.dirty : Object.entries(shared(DRAFTS) ?? {}).some(([p, by]) => same(p, path) && by[props()?.tab])) {
      this.closing = path;
      ask(props()?.tab, { path });
    } else this.drop(path);
  }

  drop(path) {
    const tab = props()?.tab, { files = [], path: shown } = opened(tab) ?? {}, left = files.filter(f => !same(f, path));
    if (same(path, this.path)) this.putBy();
    for (const view of this.views.filter(v => same(v.path, path))) {
      view.code?.release();
      view.page?.close();
      if (view.asset) dropCopy(view.asset);
    }
    this.views = this.views.filter(v => !same(v.path, path));
    this.closing = null;
    ask(tab, { files: left, path: same(shown, path) ? left[Math.min(files.findIndex(f => same(f, path)), left.length - 1)] ?? null : shown });
    const pane = panes().find(p => p.mod === "viewer" && p.tab === tab)?.pane;
    // Alone in its tab it stays, empty: closing it would close the tab too.
    if (!left.length && pane && panes().some(p => p.tab === tab && p.pane !== pane)) run("pane.close", { pane });
  }

  load(target, cx) {
    const job = this.job = {}; // only the newest load may show its result
    // As a draft of it spells the path, or the draft would not be found.
    const own = props()?.tab, spelled = Object.keys(shared(DRAFTS) ?? {}).filter(p => same(p, target.path));
    const path = spelled.find(p => shared(DRAFTS)[p][own]) ?? spelled.find(p => this.draftTab(p)) ?? target.path;
    const old = this.asset;
    this.code?.release();
    this.code = this.problem = this.conflict = this.unformatted = null;
    if (path !== this.path) this.reading = isMarkdown(path);
    this.path = path;
    this.page?.close();
    const page = this.page = isMarkdown(path) ? new Page(path, { button: this.button, follows: (url, cx) => this.follows(url, cx), fails: (why, cx) => this.unformat(why, cx, page) }) : null;
    cx.spawn(async cx => {
      try {
        await this.ready;
        if (isPicture(path)) {
          const asset = await copyPicture(path, props()?.tab);
          if (this.job !== job) { await dropCopy(asset); return; }
          this.asset = asset;
          cx.notify();
          if (old) await dropCopy(old);
          return;
        }
        let raw = null, gone = "This file is no longer there.";
        try { raw = await readTextFile(path); } catch (e) { gone = `Can't read this file: ${e?.message ?? e}.`; }
        if (this.job !== job) return;
        const from = this.draftTab(path), draft = from && shared(DRAFTS)[path][from];
        if (raw === null) this.problem = draft ? `${gone} Your unsaved text is still here.` : gone;
        if (draft) {
          // `disk` is what the draft was written on: if the file has moved on since, saving asks.
          this.show(draft.disk);
          this.now = draft.text;
          this.code.set_value(draft.text);
          this.putDraft(path, from, draft);
        } else if (raw !== null) this.show(raw);
        this.goTo(target);
      } catch (e) {
        if (this.job === job) Object.assign(this, { asset: null, problem: `Can't open this file: ${e?.message ?? e}` });
      } finally { cx.notify(); }
    });
  }

  // Shows the file's text, in the editor that is there if it can be edited.
  show(raw) {
    const { text, back } = unpack(raw);
    // An editor that doesn't hand back the very same text would damage the file on saving.
    const exact = () => this.code.value() === text && back(text) === raw && !raw.includes("\uFFFD");
    if (this.code && !this.locked) this.code.set_value(text);
    else this.make(text, false);
    this.locked = !exact();
    if (this.locked) this.make(text, true);
    Object.assign(this, { disk: raw, text, now: text, back });
  }

  // The page can't be shown formatted: in the editor, then.
  unformat(why, cx, page = this.page) {
    const away = this.views.find(v => v.page === page);
    if (away) Object.assign(away, { reading: false, unformatted: why });
    if (away || page !== this.page || !this.reading) return;
    const typing = this.handle.is_focused();
    Object.assign(this, { reading: false, unformatted: why });
    if (typing) this.takeKeys();
    cx.notify();
  }

  make(text, readonly) {
    const t = theme(), s = settings(), hard_tabs = /^\t/m.test(text);
    this.code?.release();
    const code = this.code = EditorState.new({ value: text, readonly, hard_tabs, tab_size: hard_tabs || /^ {4}\S/m.test(text) && !/^ {2}\S/m.test(text) ? 4 : 2,
      language: nestsDeep(text) ? "text" : LANG[extension(this.path)] ?? (extension(this.path) || "text"), font_family: s.font_family, font_size: s.font_size,
      syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.muted, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
    code.on("change", (_e, cx) => {
      if (this.code !== code) return;
      const was = this.dirty;
      this.now = code.value();
      if (!this.drafting) {
        this.drafting = true;
        // Rarer for a long text: every draft is written out whole.
        cx.timer.after(Math.min(3000, Math.max(1000, this.now.length / 50)), () => { this.drafting = false; this.keepDraft(); });
      }
      if (!this.dirty) this.conflict = this.closing = null;
      if (was !== this.dirty) cx.notify();
    });
  }

  goTo({ line, column, at }) {
    if (!this.code) return;
    if (line) {
      this.reading = false; // formatted text has no line numbers to go to
      const start = offsetOf(this.now, line, column ?? 1);
      this.select(start, start);
    }
    // Not for a click from before a restart: the keyboard belongs to the terminal then.
    if (Date.now() - at < 10000) this.takeKeys();
  }

  select(start, end) {
    // The editor refuses a place inside an emoji.
    try { this.code.set_selected_range({ start: Math.min(start, this.now.length), end: Math.min(end, this.now.length) }); } catch {}
  }

  // Shows what an agent wrote meanwhile, unless there are edits here.
  follow(cx) {
    if (!this.code || this.dirty || this.busy) return;
    const { path, code, disk } = this;
    cx.spawn(async cx => {
      const raw = await readTextFile(path).catch(() => null);
      if (raw === null || raw === disk || this.code !== code || this.disk !== disk || this.dirty || code.value() !== this.text || this.busy) return;
      const at = code.selected_range();
      this.show(raw);
      this.select(at.start, at.end);
      cx.notify();
    });
  }

  save(cx, { over = false } = {}) {
    if (this.busy || !this.dirty) return;
    const { path, code, disk, back } = this, text = code.value();
    if (tooBig(back(text))) {
      this.problem = `${fileName(path)} was not saved: it is over 1 MiB, more than Herdr can read again. Your text is still here.`;
      cx.notify();
      return;
    }
    this.busy = true;
    cx.spawn(async cx => {
      try {
        const current = await readTextFile(path);
        if (this.code !== code) return;
        const raw = back(text);
        if (current !== disk && current !== raw && !over) { this.conflict = current === null ? "gone" : "changed"; return; }
        await writeTextFile(path, raw, current);
        if (this.code !== code) return;
        Object.assign(this, { disk: raw, text, now: code.value(), conflict: null, problem: null });
        this.keepDraft();
      } catch (e) { this.problem = `${fileName(path)} was not saved: ${e?.message ?? e}`; }
      finally {
        this.busy = false;
        if (same(this.closing, path) && !this.dirty) this.drop(path);
        cx.notify();
      }
    });
  }

  // Closes the file without its edits.
  discard() {
    this.now = this.text;
    this.keepDraft();
    this.drop(this.path);
  }

  // Drops the edits for what is on disk now, but only once that was read.
  reload(cx) {
    const { path, code } = this, was = code.value();
    cx.spawn(async cx => {
      try {
        const raw = await readTextFile(path);
        if (this.code !== code || this.busy || code.value() !== was) return; // typed on meanwhile: ask again
        if (raw === null) { this.conflict = "gone"; return; }
        this.show(raw);
        this.conflict = this.problem = this.closing = null;
        this.putDraft(path, props()?.tab, null);
        this.takeKeys();
      } catch (e) { if (this.code === code) this.problem = `Can't read the new one: ${e?.message ?? e}. Your text is still here.`; }
      finally { cx.notify(); }
    });
  }

  // A link in formatted text. Files as from a terminal; a program or a missing file does nothing.
  follows(url, cx) {
    if (/^https?:/i.test(url)) return cx.open_url(url);
    const at = /(?:#L|:)(\d+)(?:[-:]L?\d+)?$/i.exec(url), from = this.path, tab = props()?.tab;
    cx.spawn(async () => {
      const path = await findFile(at ? url.slice(0, at.index) : url, from);
      if (path) await handleLink({ link: { kind: "file", path, line: at ? Number(at[1]) : null }, source: { tab } });
    });
  }

  // Where the pane is, for the top row: the mouse's moves tell it exactly, a change of size only how wide it is.
  place(width, x) {
    const tab = props()?.tab, zoom = settings().zoom ?? 1, all = shared("viewer.box") ?? {}, was = all[tab];
    const box = { width: Math.round(width / zoom) };
    box.x = x !== undefined ? Math.round(x / zoom) : was?.x != null ? was.x + was.width - box.width : null;
    if (was?.x === box.x && was?.width === box.width) return;
    setShared("viewer.box", Object.fromEntries([...Object.entries(all).filter(([id]) => shared("viewer.open")?.[id]), [tab, box]]));
  }

  button(t, id, label, action, primary = false) {
    return h_flex().id(id).h(24).px(9).flex_none().items_center().rounded(6).text_size(12).cursor_pointer()
      .bg(primary ? t.solid : t.hover).text_color(primary ? t.solid_foreground : t.foreground)
      .hover(s => s.opacity(0.85)).on_click((_e, cx) => action(cx)).child(label);
  }

  notice(t, text, ...buttons) {
    return h_flex().px(14).py(7).gap(8).flex_none().items_center().bg(t.raised).text_size(12.5)
      .child(div().flex_1().min_w(0).child(text)).children(buttons);
  }

  render(cx) {
    const t = theme();
    const own = props()?.tab, target = opened(own), files = target?.files ?? [], top = inTopRow(layout()) && shared("viewer.top") !== false; // false: the row is too narrow
    if (target && target.at !== this.seen && !this.busy) {
      this.seen = target.at;
      // Not from within a render: the editor can't move its cursor there.
      cx.spawn(async cx => { await cx.sleep(0); if (target.close) this.shut(target.close, cx); else this.open(target, cx); cx.notify(); });
    }
    const kept = Object.keys(shared(DRAFTS) ?? {}).find(path => {
      const from = this.draftTab(path);
      return from && (same(path, this.path) ? this.code && !this.dirty && from !== own : !files.some(f => same(f, path)));
    });
    return v_flex().id("viewer").size_full().min_h(0).overflow_hidden().bg(t.background).text_color(t.foreground).text_size(13)
      .track_focus(this.handle)
      .on_size_change((size, cx) => { if (top) this.place(size.width); })
      .on_window_mouse_move(e => { if (top && e.bounds) this.place(e.bounds.width, e.bounds.x); })
      .when(!top && files.length > 1, el => el.child(div().h(TAB_HEIGHT + 5).flex_none().bg(t.chrome).child(fileTabs(t, own, this.strip, cx))))
      .when(Boolean(this.path), el => el.child(h_flex().h(34).px(14).gap(8).flex_none().items_center().border_b(1).border_color(t.border)
        .when(!top && files.length < 2, h => h.child(div().flex_none().max_w(260).truncate().font_medium().child(fileName(this.path))))
        .when(this.dirty, h => h.child(div().flex_none().text_size(12).text_color(t.muted).child("Unsaved")))
        .when(Boolean(this.code) && this.locked, h => h.child(div().flex_none().text_size(12).text_color(t.muted)
          .tooltip("Its line endings or characters can't be kept exactly").child("Read-only")))
        .child(div().id("viewer-folder").flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).tooltip(this.path).child(folderOf(this.path)))
        .when(Boolean(this.code) && this.reading && this.page?.headings.length > 2, h => h.child(this.button(t, "viewer-toc", "Contents", cx => { this.page.contents = !this.page.contents; cx.notify(); })))
        .when(Boolean(this.code) && isMarkdown(this.path), h => h.child(this.button(t, "viewer-mode", this.reading ? "Edit" : "Preview", cx => {
          this.reading = !this.reading;
          this.unformatted = null;
          this.takeKeys();
          cx.notify();
        })))
        .when(this.dirty, h => h.child(this.button(t, "viewer-save", "Save", cx => this.save(cx), true)))
        // Only once the file was read: Explorer would run a "folder" that is really a program.
        .when(Boolean(this.code || this.asset) && !explorerSplits(folderOf(this.path)), h => h.child(this.button(t, "viewer-explorer", "Show folder", () => {
          exec("explorer.exe", [folderOf(this.path).replace(/\//g, "\\")]).catch(() => {});
        })))))
      .when(Boolean(this.problem), el => el.child(this.notice(t, this.problem)))
      .when(Boolean(this.unformatted), el => el.child(this.notice(t, `Shown as plain text: ${this.unformatted}.`)))
      .when(this.conflict === "changed", el => el.child(this.notice(t, "This file changed on disk since you opened it.",
        this.button(t, "viewer-reload", "Load the new one", cx => this.reload(cx)),
        this.button(t, "viewer-over", "Save mine over it", cx => this.save(cx, { over: true })))))
      .when(this.conflict === "gone", el => el.child(this.notice(t, "This file was deleted. Your text is only here.",
        this.button(t, "viewer-again", "Save it again", cx => this.save(cx, { over: true }), true))))
      .when(Boolean(this.closing) && this.dirty, el => el.child(this.notice(t, `${fileName(this.path)} has unsaved changes.`,
        this.button(t, "viewer-save-close", "Save and close", cx => this.save(cx), true),
        this.button(t, "viewer-drop-close", "Close without saving", () => this.discard()),
        this.button(t, "viewer-stay", "Keep open", cx => { this.closing = null; cx.notify(); }))))
      .when(Boolean(kept), el => el.child(this.notice(t, `${fileName(kept ?? "")} has unsaved text.`,
        this.button(t, "viewer-kept", "Open", cx => {
          if (same(kept, this.path)) { this.load({ path: kept, at: Date.now() }, cx); cx.notify(); } else ask(own, { files: [...files, kept], path: kept });
        }))))
      .when(Boolean(this.asset), el => el.child(h_flex().flex_1().min_h(0).p(12).items_center().justify_center().child(image(this.asset).size_full())))
      .when(Boolean(this.code) && this.reading, el => {
        this.page.show(this.now, cx);
        return el.when(this.page.waiting > 0, e => e.child(this.notice(t, `${this.page.waiting} picture${this.page.waiting > 1 ? "s" : ""} on this page would come from the web.`,
          this.button(t, "viewer-web", "Load", cx => this.page.loadWeb(cx))))).child(this.page.render(t));
      })
      .when(Boolean(this.code) && !this.reading, el => el.child(Editor.new(this.code).flex_1().min_h(0)))
      .when(!this.path, el => el.child(div().p(16).text_color(t.muted).child("Ctrl+click a picture or text file in a terminal to open it here.")));
  }
}
