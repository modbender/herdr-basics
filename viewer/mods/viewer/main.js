// A tab's viewer pane: a picture, or a text file to edit; Markdown is shown formatted first. link.js says which file, in
// shared "viewer.open" by tab. A pane reopened after a restart finds its file there again.
import { View, div, image } from "gpui-kit";
import { h_flex, v_flex, Editor, EditorState } from "gpui-base";
import { checking, exec, focused, nextCommand, panes, props, readTextFile, setShared, settings, shared, theme, window, writeTextFile } from "herdr";
import { handleLink } from "./link.js";
import { Page } from "./page.js";
import { copyPicture, dropCopies, findFile } from "./picture.js";
import { explorerSplits, extension, fileName, folderOf, isMarkdown, isPicture, nestsDeep, offsetOf, same, tooBig, unpack } from "./text.js";

const LANG = { js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "javascript", ts: "typescript", tsx: "tsx", py: "python", rs: "rust",
  sh: "bash", ps1: "powershell", md: "markdown", yml: "yaml", h: "cpp", hpp: "cpp", cc: "cpp", cs: "csharp", rb: "ruby", uproject: "json", uplugin: "json" };
// { path: { tab: { disk, text } } }: edits not saved yet. Shared, because localStorage belongs to one tab.
const DRAFTS = "viewer.drafts";

export default class Viewer extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    if (checking()) return;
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
    this.page?.close();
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

  // The file last asked for. Unsaved edits to another one are settled first.
  open(target, cx) {
    if (same(target.path, this.path) && this.code) this.goTo(target);
    else if (this.dirty) this.waiting = target;
    else this.load(target, cx);
  }

  load(target, cx) {
    const job = this.job = {}; // only the newest load may show its result
    // As a draft of it spells the path, or the draft would not be found.
    const own = props()?.tab, spelled = Object.keys(shared(DRAFTS) ?? {}).filter(p => same(p, target.path));
    const path = spelled.find(p => shared(DRAFTS)[p][own]) ?? spelled.find(p => this.draftTab(p)) ?? target.path;
    this.code?.release();
    this.code = this.waiting = this.problem = this.conflict = this.asset = this.unformatted = null;
    if (path !== this.path) this.reading = isMarkdown(path);
    this.path = path;
    this.page?.close();
    this.page = isMarkdown(path) ? new Page(path, { button: this.button, follows: (url, cx) => this.follows(url, cx), fails: (why, cx) => this.unformat(why, cx) }) : null;
    cx.spawn(async cx => {
      try {
        if (isPicture(path)) {
          const asset = await copyPicture(path, props()?.tab);
          if (this.job !== job) return;
          this.asset = asset;
          cx.notify();
          await dropCopies(props()?.tab, [asset]);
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
        if (this.job === job) this.problem = `Can't open this file: ${e?.message ?? e}`;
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
  unformat(why, cx) {
    if (!this.reading) return;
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
      if (!this.dirty) this.conflict = null;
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

  save(cx, { over = false, then = this.waiting } = {}) {
    if (this.busy) return;
    if (!this.dirty) {
      if (then) this.load(then, cx);
      cx.notify();
      return;
    }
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
        const next = this.waiting ?? then; // another file may have been clicked meanwhile
        if (next && !this.dirty) this.load(next, cx);
      } catch (e) { this.problem = `${fileName(path)} was not saved: ${e?.message ?? e}`; }
      finally { this.busy = false; cx.notify(); }
    });
  }

  // Drops the edits to open `target`.
  discard(target, cx) {
    this.now = this.text;
    this.keepDraft();
    this.load(target, cx);
    cx.notify();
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
        this.conflict = this.problem = this.waiting = null;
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
    const target = shared("viewer.open")?.[props()?.tab];
    if (target && target.at !== this.seen) {
      this.seen = target.at;
      // Not from within a render: the editor can't move its cursor there.
      cx.spawn(async cx => { await cx.sleep(0); this.open(target, cx); cx.notify(); });
    }
    const kept = Object.keys(shared(DRAFTS) ?? {}).find(path => {
      const from = !same(path, this.waiting?.path) && this.draftTab(path);
      return from && (!same(path, this.path) || (this.code && !this.dirty && from !== props()?.tab));
    });
    return v_flex().id("viewer").size_full().min_h(0).overflow_hidden().bg(t.background).text_color(t.foreground).text_size(13)
      .track_focus(this.handle)
      .when(Boolean(this.path), el => el.child(h_flex().h(34).px(14).gap(8).flex_none().items_center().border_b(1).border_color(t.border)
        .child(div().flex_none().max_w(260).truncate().font_medium().child(fileName(this.path)))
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
      .when(Boolean(this.waiting), el => el.child(this.notice(t, `Unsaved changes. Open ${fileName(this.waiting?.path ?? "")}?`,
        this.button(t, "viewer-save-open", "Save and open", cx => this.save(cx, { then: this.waiting }), true),
        this.button(t, "viewer-drop-open", "Discard and open", cx => this.discard(this.waiting, cx)),
        this.button(t, "viewer-stay", "Stay", cx => { this.waiting = null; cx.notify(); }))))
      .when(Boolean(kept), el => el.child(this.notice(t, `${fileName(kept ?? "")} has unsaved text.`,
        this.button(t, "viewer-kept", "Open", cx => { this[same(kept, this.path) ? "load" : "open"]({ path: kept, at: Date.now() }, cx); cx.notify(); }))))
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
