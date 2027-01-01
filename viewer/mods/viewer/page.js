// Draws a Markdown file the way GitHub shows it. blocks.js cuts it up, Herdr's own Markdown view draws the plain text.
import { div, image } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle, TextView } from "gpui-base";
import { props, settings, theme } from "herdr";
import { parse } from "./blocks.js";
import { copyPicture, dropCopies, dropCopy, fetchPicture, findFile } from "./picture.js";
import { formatted, isPicture } from "./text.js";
import { highlight } from "./vendor/markdown-libs.js";

const ALERTS = { note: ["Note", "ansi4"], tip: ["Tip", "ansi2"], important: ["Important", "ansi5"], warning: ["Warning", "ansi3"], caution: ["Caution", "ansi1"] };
const COLORS = { keyword: "ansi5", operator: "ansi5", tag: "ansi5", name: "ansi5", string: "ansi2", regexp: "ansi2", addition: "ansi2", char: "ansi2", comment: "muted", quote: "muted", meta: "muted", doctag: "muted",
  number: "ansi1", literal: "ansi1", deletion: "ansi1", title: "ansi4", section: "ansi4", attr: "ansi4", attribute: "ansi4", property: "ansi4", link: "ansi4", type: "ansi3", class: "ansi3", built_in: "ansi6", variable: "ansi6",
  symbol: "ansi6", bullet: "ansi6", params: null, "title.class": "ansi3", "selector-tag": "ansi5", "selector-class": "ansi4", "selector-id": "ansi4", "template-variable": "ansi6" };
const colorOf = scope => (COLORS[scope] !== undefined ? COLORS[scope] : COLORS[scope?.split(".")[0]]) ?? "foreground";
const isWeb = src => /^https?:\/\//i.test(src);
const picturesIn = list => list.flatMap(b => [...(b.images ?? []), ...picturesIn(b.blocks ?? []), ...(b.type === "list" ? b.items.flatMap(i => picturesIn(i.blocks)) : [])]);

const codeIn = list => list.flatMap(b => b.type === "code" ? [b] : [...codeIn(b.blocks ?? []), ...(b.type === "list" ? b.items.flatMap(i => codeIn(i.blocks)) : [])]);

// What every drawing has to describe: past a certain number Herdr stops the drawing, and the whole pane with it.
// In milliseconds as measured; Herdr allows about 50.
const costOf = list => list.reduce((n, b) => n + (b.type === "heading" ? 0.045 : 0.03) + (b.images?.length ?? 0) * 0.02 + costOf(b.blocks ?? []) + (b.type === "list" ? b.items.reduce((m, i) => m + 0.02 + costOf(i.blocks), 0) : (b.items?.length ?? 0) * 0.04), 0);

// Code in parts short enough to be coloured one by one: cut at blank lines before a line that isn't indented.
function portions(code) {
  const out = [];
  for (const piece of code.split(/\n\n(?=\S)/)) {
    if (out.length && out.at(-1).length + piece.length < 2000) out[out.length - 1] += `\n\n${piece}`; else out.push(piece);
  }
  return out;
}

export class Page {
  // `fails(why, cx)`: the text can't be shown formatted.
  constructor(path, { button, follows, fails }) {
    Object.assign(this, { path, button, follows, fails, blocks: null, headings: [], anchors: {}, links: [], scroll: ScrollHandle.new(), assets: new Map(), folded: new Map(), fetching: 0, contents: false });
  }

  close() { this.closed = true; this.scroll.release(); }

  // The file's text now. Its pictures are fetched as they turn up.
  show(text, cx) {
    if (text === this.text) return;
    this.text = text;
    const current = () => !this.closed && this.text === text, start = this.beat = Date.now();
    let read = false;
    const fail = (why, cx) => { this.text = this.blocks = null; this.fails(why, cx); };
    // Herdr may stop the script for good in the middle of a step.
    const watch = cx => cx.timer.after(1500, cx => {
      if (read || !current()) return;
      if (Date.now() - this.beat > 1400 || Date.now() - start > 8000) fail("takes too long to format", cx); else watch(cx);
    });
    watch(cx);
    cx.spawn(async cx => {
      try {
        await cx.sleep(0); // not from within a drawing
        if (text.length > 300000) throw new Error("too long to format");
        const made = await this.work(cx, parse(formatted(text.replace(/\r\n?/g, "\n"))), current);
        if (!made) return;
        const cost = costOf(made.blocks);
        if (cost > 25) throw new Error("too long to format");
        read = true;
        Object.assign(this, made, { copied: null });
        cx.notify();
        this.fetch(cx);
        if (await this.work(cx, this.color(codeIn(this.blocks), Math.min(3500, (30 - cost) * 200)), current)) cx.notify();
      } catch (e) { if (!read && current()) fail(e.message, cx); }
    });
  }

  // Runs `steps` in slices: Herdr draws nothing meanwhile, and stops a script after half a second.
  async work(cx, steps, current) {
    for (;;) {
      const start = this.beat = Date.now();
      while (Date.now() - start < 25) { const { done, value } = steps.next(); if (done) return value ?? true; }
      await cx.sleep(1);
      if (!current()) return null;
    }
  }

  *color(list, most = 3500) {
    let spans = 0;
    for (const b of list) {
      // Every drawing describes the whole page again: past this many pieces the rest stays plain.
      if (!b.language || b.code.length > 30000 || spans > most * 0.9) continue;
      const all = [];
      for (const part of portions(b.code.replace(/\t/g, "    "))) {
        const lines = part.length > 3000 ? part.split("\n").map(text => [{ text }]) : highlight(part, b.language.toLowerCase());
        if (!lines) break; // a language it doesn't know
        if (all.length) all.push([]);
        for (const line of lines) all.push(line.reduce((out, { text, scope }) => {
          const color = colorOf(scope), last = out.at(-1);
          if (last && (last.color === color || !text.trim())) last.text += text; else out.push({ text, color });
          return out;
        }, []));
        yield;
      }
      const count = all.reduce((n, line) => n + 1 + line.length, 0);
      if (all.length && spans + count <= most) { b.lines = all; spans += count; }
    }
  }

  // Pictures not asked for yet, on the web or here.
  missing(web) { return [...new Set(picturesIn(this.blocks ?? []).map(p => p.src))].filter(src => !this.assets.has(src) && isWeb(src) === web); }

  get waiting() { return this.missing(true).length; }

  // A hundred for each click.
  loadWeb(cx) { this.fetch(cx, this.missing(true).slice(0, 100)); cx.notify(); }

  fetch(cx, todo = this.missing(false)) {
    for (const src of todo) this.assets.set(src, null);
    const tab = props()?.tab;
    const one = async src => {
      try {
        const file = isWeb(src) ? null : await findFile(src, this.path);
        if (!isWeb(src) && !(file && isPicture(file))) throw new Error("not a picture");
        const asset = isWeb(src) ? await fetchPicture(src, tab) : await copyPicture(file, tab);
        if (this.closed) await dropCopy(asset); else this.assets.set(src, asset);
      } catch { this.assets.set(src, false); }
    };
    cx.spawn(async cx => {
      this.fetching++;
      while (todo.length && !this.closed) { await Promise.all(todo.splice(0, 6).map(one)); cx.notify(); }
      // Not while others are on their way: theirs would go too.
      if (!--this.fetching && !this.closed) await dropCopies(tab, [...this.assets.values()].filter(Boolean));
    });
  }

  link(url, cx) {
    const own = /^#l:(\d+)$/.exec(url); // write.js gives Herdr only numbers
    if (own) url = this.links?.[own[1]] ?? "";
    if (!url.startsWith("#") || !this.blocks) return this.follows(url, cx);
    let id = url.slice(1);
    try { id = decodeURIComponent(id); } catch {}
    const at = id.startsWith("fn:") ? this.blocks.length - 1 : this.headings.find(h => h.id === id.toLowerCase())?.top ?? (Object.hasOwn(this.anchors, id) ? this.anchors[id] : undefined);
    if (at !== undefined) this.goTo(at, cx);
  }

  // The handle only scrolls until a block is in sight; from below, that puts it at the top.
  goTo(at, cx) {
    this.scroll.scroll_to_item(this.blocks.length - 1);
    cx.notify();
    cx.timer.after(30, cx => { if (!this.closed) { this.scroll.scroll_to_item(at); cx.notify(); } });
  }

  words(key, { html, table }) { return (table ? TextView.markdown(key, table).raw_html(false) : TextView.html(key, html)).selectable(true).on_link_click((url, cx) => this.link(url, cx)); }

  list(list, key, t) { return list.map((b, i) => this.block(b, `${key}-${i}`, t)); }

  block(b, key, t) {
    switch (b.type) {
      case "heading": return v_flex().w_full().when(b.align === "center", d => d.items_center()).when(b.align === "right", d => d.items_end()).pt(b.depth < 3 ? 10 : 4).when(b.depth < 3, d => d.pb(4).border_b(1).border_color(t.border)).child(this.words(key, b));
      case "code": return this.code(b, key, t);
      case "alert": {
        const [name, color] = ALERTS[b.kind];
        return v_flex().gap(6).pl(14).py(4).border_l(3).border_color(t[color]).child(div().font_medium().text_color(t[color]).child(name)).children(this.list(b.blocks, key, t));
      }
      case "quote": return v_flex().gap(8).pl(14).border_l(3).border_color(t.border).text_color(t.muted).children(this.list(b.blocks, key, t));
      case "list": return v_flex().gap(6).children(b.items.map((item, i) => h_flex().items_start().gap(8)
        .child(div().flex_none().min_w(18).text_color(t.muted).child(item.mark))
        .child(v_flex().flex_1().min_w(0).gap(8).children(this.list(item.blocks, `${key}-${i}`, t)))));
      case "align": return v_flex().gap(8).when(b.align === "center", d => d.items_center().text_center()).when(b.align === "right", d => d.items_end()).children(this.list(b.blocks.map(x => x.type === "heading" ? { ...x, align: b.align } : x), key, t));
      case "images": return h_flex().flex_wrap().gap(6).children(b.images.map((p, i) => this.picture(p, `${key}-${i}`, t)));
      case "details": {
        const open = this.folded.get(key) ?? b.open;
        return v_flex().gap(8)
          .child(h_flex().id(key).gap(6).items_center().cursor_pointer().on_click((_e, cx) => { this.folded.set(key, !open); cx.notify(); })
            .child(div().w(12).flex_none().text_color(t.muted).child(open ? "▾" : "▸")).child(div().flex_1().min_w(0).child(TextView.html(`${key}-s`, b.html))))
          .when(open, d => d.child(v_flex().gap(10).pl(18).children(this.list(b.blocks, key, t))));
      }
      case "rule": return div().h(1).w_full().my(6).bg(t.border);
      case "footnotes": return v_flex().gap(4).mt(8).pt(10).border_t(1).border_color(t.border).text_size(12.5).text_color(t.muted)
        .children(b.items.map(({ n, ...note }) => h_flex().items_start().gap(8).child(div().flex_none().min_w(18).child(`${n}.`)).child(div().flex_1().min_w(0).child(this.words(`${key}-${n}`, note)))));
      default: return this.words(key, b);
    }
  }

  picture({ src, alt, width, href }, key, t) {
    const asset = this.assets.get(src), name = alt || src.split(/[\\/]/).pop();
    const shown = asset ? image(asset).max_w_full().when(Boolean(width), i => i.w(width))
      : div().px(8).py(3).rounded(4).border(1).border_color(t.border).text_size(12).text_color(t.muted).child(asset === false ? `${name} (can't be shown)` : name);
    return div().id(key).max_w_full().tooltip(href || name).when(Boolean(href), d => d.cursor_pointer().on_click((_e, cx) => this.link(href, cx))).child(shown);
  }

  code({ code, language, lines }, key, t) {
    return v_flex().rounded(6).bg(t.raised).overflow_hidden()
      .child(h_flex().pl(14).pr(6).pt(6).items_center().justify_between().child(div().text_size(12).text_color(t.muted).child(language))
        .child(this.button(t, `${key}-copy`, this.copied === key ? "Copied" : "Copy", cx => {
          cx.write_to_clipboard(code);
          this.copied = key;
          cx.timer.after(1500, cx => { if (this.copied === key) { this.copied = null; cx.notify(); } });
          cx.notify();
        })))
      .child(v_flex().px(14).pt(2).pb(12).font_family(settings().font_family ?? "JetBrains Mono").text_size(12.5)
        .children(lines ? lines.map(line => h_flex().flex_wrap().min_h(19).children(line.map(({ text, color }) => div().max_w_full().text_color(t[color]).child(text))))
          : [div().line_height("19px").child(code.replace(/\t/g, "    "))]));
  }

  render(t) {
    const id = `viewer-md-${this.path}`;
    if (!this.blocks) return div().flex_1(); // for a moment
    return v_flex().flex_1().min_h(0)
      .when(this.contents, d => d.child(v_flex().id("viewer-contents").flex_none().h(Math.min(260, 20 + 22 * this.headings.length)).px(20).py(8).gap(2).border_b(1).border_color(t.border).overflow_y_scrollbar()
        .children(this.headings.map((h, i) => div().id(`viewer-h-${i}`).flex_none().h(20).pl(14 * (h.depth - 1)).truncate().text_size(12.5).text_color(h.depth < 3 ? t.foreground : t.muted).cursor_pointer().hover(s => s.text_color(t.accent))
          .on_click((_e, cx) => this.goTo(h.top, cx)).child(h.title)))))
      .child(v_flex().id(id).flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
        .children(this.blocks.map((b, i) => div().flex_none().px(20).pt(i ? 5 : 12).pb(i === this.blocks.length - 1 ? 24 : 5).child(this.block(b, `b${i}`, t)))));
  }
}
