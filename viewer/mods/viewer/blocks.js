// A Markdown file as the blocks GitHub shows (tested by blocks.test.js). Herdr's Markdown view draws the plain
// text; what it can't (pictures, alerts, coloured code, folding sections, footnotes) is cut out for page.js.
import { emoji, lex as lexAll, MOST } from "./vendor/markdown-libs.js";
import { attr, table, write } from "./write.js";

// Pictures, addresses and tags are only stepped over.
const INLINE = new RegExp(["!?\\[[^[\\]]*\\]\\([^)]*\\)", "\\]\\([^)]*\\)", "<https?:[^>]*>", "https?://[^\\s)<>\"]+",
  "<(?<level>su[bp])>(?<small>[^<]*)</su[bp]>", "<[a-z][^>]*>", "\\[\\^(?<note>[^\\]\\s]+)\\]", "(?<![\\w/]):(?<name>[a-z0-9_+-]+):"].join("|"), "gi");
const SUP = Object.fromEntries([..."0123456789+-=()ni"].map((c, i) => [c, [..."⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ"][i]]));
const SUB = Object.fromEntries([..."0123456789+-=()"].map((c, i) => [c, [..."₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎"][i]]));
const small = (text, map) => [...text].every(c => map[c]) ? [...text].map(c => map[c]).join("") : text;

// The same text with code spans, fences and comments blanked out: what only looks like markup.
function bare(text) {
  if (!/`|~~~|<!--/.test(text)) return text;
  const runs = [...text.matchAll(/`+|^[ \t]*~{3,}/gm)], ends = [], last = {};
  for (let i = runs.length - 1; i >= 0; i--) { const mark = runs[i][0].trim(); ends[i] = last[mark]; last[mark] = i; }
  let out = "", at = 0;
  for (let i = 0; i < runs.length; i++) {
    if (ends[i] === undefined) continue;
    const start = runs[i].index, end = runs[ends[i]].index + runs[ends[i]][0].length;
    const fence = runs[i][0].trim().length > 2 && !text.slice(text.lastIndexOf("\n", start - 1) + 1, start).trim();
    if (!fence && /\n[ \t]*\n/.test(text.slice(start, end))) continue;
    out += text.slice(at, start) + "\0".repeat(end - start);
    at = end;
    i = ends[i];
  }
  return (out + text.slice(at)).replace(/<!--[\s\S]*?-->/g, all => "\0".repeat(all.length));
}

const SIMPLE = /^(?:p|div|center|span|img|a|b|strong|i|em|code|kbd|br|h[1-6]|picture|source|sub|sup|small|font)$/i;
const tagsOf = html => [...html.matchAll(/<\/?([a-z][a-z0-9]*)\b[^>]*>/gi)].map(m => m[1]);

// HTML that lasts to the next blank line, where Markdown's marks are plain text.
const BLOCK = /^ {0,3}<\/?(?:address|article|aside|blockquote|body|center|dd|details|dialog|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|nav|ol|p|section|source|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:\s|\/?>|$)/i;
const escaped = text => text.replace(/^([ \t]*)(?:(#{1,6}|[-+*]|>)(?=\s)|(\d+)(?=[.)]\s))/gm, (_, space, mark, number) => mark ? `${space}\\${mark}` : `${space}${number}\\`);

// Simple HTML (a README's centred logo and badges) as Markdown. `inner`: it stood inside a tag.
function fromHtml(html, inner) {
  const text = html.split(/(\n[ \t]*\n)/).map((s, i) => (inner && !i) || BLOCK.test(s) ? escaped(s) : s).join("").replace(/<!--[\s\S]*?-->/g, "").replace(/<source\b[^>]*>|<\/?picture\b[^>]*>/gi, "")
    .replace(/<img\b[^>]*>/gi, tag => attr(tag, "src") ? `![${attr(tag, "alt").replace(/[[\]]/g, "")}](<${attr(tag, "src")}>${/^\d+/.test(attr(tag, "width")) && !/%/.test(attr(tag, "width")) ? ` "w=${parseInt(attr(tag, "width"))}"` : ""})` : "")
    .replace(/<a\b[^>]*>([\s\S]*?)<\/a>/gi, (tag, inner) => attr(tag, "href") ? `[${inner.trim()}](<${attr(tag, "href")}>)` : inner)
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, n, inner) => `\n\n${"#".repeat(n)} ${inner.replace(/<br\s*\/?>/gi, " ").trim().replace(/\s+/g, " ")}\n\n`)
    .replace(/((?:<(?:b|strong|i|em)>)+)(\s+)/gi, (all, tag, gap) => /\n\s*\n/.test(gap) ? all : ` ${tag}`).replace(/(?<!\s)(\s+)((?:<\/(?:b|strong|i|em)>)+)/gi, (all, gap, tag) => /\n\s*\n/.test(gap) ? all : `${tag} `) // "* x *" is no emphasis
    .replace(/<\/?(?:b|strong)>/gi, "**").replace(/<\/?(?:i|em)>/gi, "*").replace(/<\/?code>/gi, "`")
    .replace(/<(su[bp]|kbd)\b[^>]*>[^<]*<\/\1>|<(kbd)>(?:[^<]|<br\s*\/?>)*<\/kbd>|<\/?(?:su[bp]|kbd)\b[^>]*>/gi, (all, tag, key) => tag || key ? all : "") // alone on its line it would begin HTML
    .replace(/<br\s*\/?>(?:[ \t]*\n)?/gi, "\x02\n").replace(/<\/?(?:p|div|center)\b[^>]*>/gi, "\n\n").replace(/<\/?(?:span|small|font)\b[^>]*>/gi, "")
    .replace(/(?:\x02\n[ \t]*)+(?=\n|$|#{1,6} |<\/|\])/g, "\n").replace(/\x02/g, "\\"); // at the end of a paragraph the mark of a break is text
  return /^\s+(?:[-*+]|\d+[.)])\s/m.test(text) ? text : text.replace(/^[ \t]+/gm, "");
}

const QUOTED = `(?:"[^"]*"|'[^']*'|[^'">])*`; // a tag's inside: a ">" between quotes doesn't end it
const WRAP = new RegExp(`^\\s*<(details|div|p|center|h[1-6])\\b(${QUOTED})>([\\s\\S]*)</\\1>\\s*$`, "i");
const SUMMARY = new RegExp(`<summary\\b${QUOTED}>([\\s\\S]*?)</summary>`, "i");

// The first element of some HTML, and what follows it. null: it doesn't start with one that closes.
function firstElement(html) {
  const tag = /^\s*<(details|div|p|center|h[1-6])\b/i.exec(html)?.[1];
  if (!tag) return null;
  let depth = 0;
  for (const m of bare(html).matchAll(new RegExp(`<(/?)${tag}\\b${QUOTED}>`, "gi"))) {
    depth += m[1] ? -1 : 1;
    if (!depth) return [html.slice(0, m.index + m[0].length), html.slice(m.index + m[0].length)];
  }
  return null;
}

const NAMED = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'", nbsp: " " };
const unescaped = text => text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi, (all, number, hex, name) => {
  const code = number ? Number(number) : hex ? parseInt(hex, 16) : 0;
  return name ? (Object.hasOwn(NAMED, name.toLowerCase()) ? NAMED[name.toLowerCase()] : all) : code > 0 && code < 0x110000 && !(code > 0xd7ff && code < 0xe000) ? String.fromCodePoint(code) : all;
});

// The address GitHub gives a heading.
const slug = title => title.toLowerCase().replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, "").trim().replace(/\s/g, "-");
const plain = tokens => (tokens ?? []).map(t => t.type === "image" ? "" : t.tokens ? plain(t.tokens) : t.type === "html" ? "" : t.text ?? "").join("");

// The text in parts that can be read one by one, and its footnotes. Herdr stops a script after half a second, and
// reading gets slower with length. A part never begins inside code, HTML or a list.
function* cut(text) {
  const parts = [], notes = new Map();
  let part = [], size = 0, blank = true, free = true, n = 0; // free: no paragraph goes on from the line before
  let fence = null, until = null, html = false, item = 0, note = null; // item: how far a list's text is indented
  const endNote = () => { if (note && !notes.has(note.name)) notes.set(note.name, note.lines.map(l => l.replace(/^(?: {4}|\t)/, "")).join("\n").trim()); note = null; };
  for (const line of text.split("\n")) {
    if (++n % 300 === 0) yield;
    const indent = line.search(/\S/), empty = indent < 0, after = blank, alone = free;
    blank = empty;
    free = empty || /^(?: {0,3}#{1,6}(?:\s|$)|[\s>]*$)/.test(line);
    if (note) {
      if (empty || /^(?: {4}|\t)/.test(line) || (!after && !/^ {0,3}(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|>|`{3}|~{3}|<|\[\^[^\]\s]+\]:)/.test(line))) { note.lines.push(line); continue; }
      endNote();
    }
    // The end of its quote or list item ends the code too.
    if (fence && (fence.quoted ? !/^\s*>/.test(line) : !empty && indent < fence.item)) fence = null;
    if (fence) {
      const end = /^(\s*)(`{3,}|~{3,})\s*$/.exec(fence.quoted ? line.replace(/^[\s>]*>/, "") : line);
      if (end?.[2].startsWith(fence.mark) && end[1].length < fence.base + 4) fence = null;
    } else if (until) { if (line.toLowerCase().includes(until)) until = null; }
    else if (html) html = !empty;
    else if (!empty) {
      const [, name, words] = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]*(.*)$/.exec(line) ?? [];
      if (name) { note = { name, lines: [words] }; part.push(""); continue; }
      const heading = /^#{1,6}(?:\s|$)/.test(line);
      if (part.length && (heading || (size > 6000 && after && /^[\p{L}*_`[(!]/u.test(line) && !/^[*_] /.test(line)))) { parts.push(part.join("\n") + "\n"); part = []; size = 0; }
      const mark = indent < item + 4 && /^\s*(?:(?:[-*+]|\d{1,9}[.)])\s+)+/.exec(line)?.[0];
      if (mark) item = mark.length; else if (heading || (after && indent < item)) item = heading ? 0 : indent;
      const [, before, ticks] = /^([\s>]*(?:(?:[-*+]|\d+[.)])\s+)*)(`{3,}(?=[^`]*$)|~{3,})/.exec(line) ?? [];
      if (ticks) {
        const quoted = before.includes(">"), at = before.length - (before.lastIndexOf(">") + 1);
        if (mark || /\S/.test(before.slice(before.length - at)) || at < (quoted ? 5 : item + 4)) fence = { mark: ticks, base: quoted ? 1 : at >= item ? item : 0, quoted, item: at >= item ? item : 0 };
      } else {
        const open = /^ {0,3}<(!--|\?|!\[cdata\[|![a-z]|pre\b|script\b|style\b|textarea\b)/i.exec(line)?.[1].toLowerCase(), close = open === "!--" ? "-->" : open === "?" ? "?>" : open === "![cdata[" ? "]]>" : open?.[0] === "!" ? ">" : `</${open}>`;
        if (open) until = line.toLowerCase().includes(close) ? null : close;
        else html = BLOCK.test(line) || (alone && /^ {0,3}<\/?[a-z][\w-]*(?:\s[^<>]*)?>\s*$/i.test(line));
      }
    }
    part.push(line);
    size += line.length;
  }
  endNote();
  parts.push(part.join("\n"));
  return { parts, notes };
}

const all = steps => { for (;;) { const { done, value } = steps.next(); if (done) return value; } };
export const sections = text => all(cut(text)).parts;

const ADDRESS = /^ {0,3}\[(?!\^)([^\]\n]+)\]:[ \t]*(?:<([^>\n]*)>|(\S+))(?:[ \t]+(?:"([^"\n]*)"|'([^'\n]*)'|\(([^)\n]*)\)))?[ \t]*$/gm;

// All of `parse` at once.
export const blocks = text => all(parse(text));

const label = text => text.trim().replace(/\s+/g, " ").toLowerCase();

// { blocks, headings, anchors: { name: top-level block }, links: [address] }, in small steps.
export function* parse(text) {
  const named = {};
  for (const m of text.matchAll(ADDRESS)) named[label(m[1])] ??= { href: m[2] ?? m[3], title: m[4] ?? m[5] ?? m[6], raw: m[0].trim() };
  let level = 0; // how deep what is read now will stand on the page
  const lex = part => lexAll(part, named, level);
  const { parts, notes } = yield* cut(text);
  const seen = new Map(), headings = [], anchors = {}, order = [];

  const inline = markdown => { const code = bare(markdown); return markdown.replace(INLINE, (all, ...rest) => {
    const { level, small: inner, note, name } = rest.at(-1);
    if (code[rest.at(-3)] === "\0") return all;
    if (level) return small(inner, level.toLowerCase() === "sup" ? SUP : SUB);
    if (note !== undefined) {
      if (!notes.has(note)) return all;
      if (!order.includes(note)) order.push(note);
      return `[${small(String(order.indexOf(note) + 1), SUP)}](#fn:${encodeURIComponent(note)})`;
    }
    return (name && Object.hasOwn(emoji, name.toLowerCase()) && emoji[name.toLowerCase()]) || all;
  }); };
  const aligned = t => t.type === "table" && t.align.some(a => a === "center" || a === "right");
  const isAlert = t => t.type === "blockquote" && /^\[!(?:note|tip|important|warning|caution)\][ \t]*(?:\n|$)/i.test(t.text);
  // What Herdr's view can't draw, at any depth.
  const special = t => ["code", "image", "hr"].includes(t.type) || t.task || (t.ordered && t.start !== 1) || isAlert(t) || aligned(t) || (t.type === "html" && /<(?:img|details|picture|pre)\b/i.test(t.raw)) ||
    [...(t.tokens ?? []), ...(t.items ?? [])].some(special);

  // Pictures out of bold text and the like; the words beside them stay bold.
  const pictured = t => t.type === "image" || (t.tokens ?? []).some(pictured);
  const spread = tokens => tokens.flatMap(t => {
    if (!["strong", "em", "del"].includes(t.type) || !pictured(t)) return [t];
    const mark = t.raw[0].repeat(t.type === "em" ? 1 : 2), out = [];
    let words = "";
    const end = () => { const inner = words.trim(); if (words) out.push({ type: "text", raw: inner ? words.replace(inner, () => mark + inner + mark) : words }); words = ""; };
    for (const x of spread(t.tokens)) if (x.type === "br" || pictured(x)) { end(); out.push(x); } else words += x.raw;
    end();
    return out;
  });

  // A paragraph with pictures: rows of pictures, and the text between them.
  function pictures(tokens, out) {
    let words = "", row = [];
    const endText = () => { words = words.replace(/(?<!\\)(?:\\\n\s*)+$/, ""); if (words.trim()) out.push({ type: "text", markdown: inline(escaped(words.trim())) }); words = ""; };
    const endRow = () => { if (row.length) out.push({ type: "images", images: row }); row = []; };
    const picture = (t, href) => ({ src: t.href, alt: t.text, width: Number(/^w=(\d+)$/.exec(t.title ?? "")?.[1]) || null, href });
    for (const t of spread(tokens)) {
      const inside = t.type === "link" && t.tokens.some(x => x.type === "image") && !plain(t.tokens).trim() ? t.tokens.filter(x => x.type === "image") : null;
      if (t.type === "image" || inside) { endText(); row.push(...(inside ?? [t]).map(x => picture(x, inside ? t.href : null))); }
      else if (row.length && (t.type === "br" || !t.raw.trim())) { if (t.type === "br") endRow(); }
      else { endRow(); words += t.raw; }
    }
    endText(); endRow();
  }

  function html(raw, out, rest) {
    // Several elements: each on its own. What Herdr can draw itself goes back as it was.
    for (let found; (found = firstElement(raw))?.[1].trim(); raw = found[1]) {
      rest = s => out.push({ type: "text", markdown: inline(s) });
      html(found[0], out, rest);
    }
    const wrap = WRAP.exec(raw);
    const simple = (s, inner) => !s.includes("`") && tagsOf(s).every(tag => SIMPLE.test(tag)) ? fromHtml(s, inner) : s;
    if (/^details$/i.test(wrap?.[1])) {
      const [all, summary] = SUMMARY.exec(wrap[3]) ?? ["", "Details"];
      out.push({ type: "details", summary: inline(simple(summary).trim().replace(/\s+/g, " ").replace(/^#+ /, "")), open: /\bopen\b/i.test(wrap[2]), blocks: walk(lex(wrap[3].replace(all, "").replace(/^[ \t]*\n/, ""))) });
    } else if (wrap) {
      const inner = /^h/i.test(wrap[1]) ? simple(raw) : simple(wrap[3], true), align = /center/i.test(wrap[1]) ? "center" : attr(wrap[2], "align").toLowerCase();
      if (inner === wrap[3] && !/\n\s*\n/.test(inner) && inner.includes("<")) return rest(raw); // a table and the like: Herdr draws it
      const inside = walk(lex(inner));
      out.push(...(["center", "right"].includes(align) ? [{ type: "align", align, blocks: inside }] : inside));
    } else if (/<(?:img|h[1-6]|picture)\b/i.test(raw) && simple(raw) !== raw) out.push(...walk(lex(simple(raw))));
    else rest(raw);
  }

  // A loose list repeats the "[x]" in the item's text.
  const unmarked = (item, list) => {
    if (item.task && list[0]?.markdown) list[0].markdown = list[0].markdown.replace(/^\s*\[[ x]\]\s+/i, "");
    return list;
  };

  const walk = tokens => {
    if (++level > MOST) throw new Error("nested too deep");
    try { return all(walking(tokens)); } finally { level--; }
  };

  function* walking(tokens, top) {
    const out = [];
    let unclosed = 0;
    let run = "", markup = false; // markup: HTML in it may still be open
    const flush = () => { if (run.trim()) out.push({ type: "text", markdown: inline(run) }); run = ""; markup = false; };
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      yield;
      if (run.length > 6000 && !markup) flush(); // a long text in one piece takes too long to read again
      if (t.type === "def" || t.type === "checkbox") continue;
      const first = i;
      if (t.type === "html") {
        // An element left open (blank lines inside end Markdown's HTML): up to where it closes.
        const tag = /^\s*<(details|div|p|center)\b/i.exec(t.raw)?.[1];
        let raw = t.raw;
        if (tag && unclosed < 20) { // each one left open is looked for to the end of the file
          const open = code => { const s = bare(code); return (s.match(new RegExp(`<${tag}\\b`, "gi"))?.length ?? 0) - (s.match(new RegExp(`</${tag}>`, "gi"))?.length ?? 0); };
          let depth = open(raw), j = i;
          while (depth > 0 && j + 1 < tokens.length) { j++; raw += tokens[j].raw; if (tokens[j].type !== "code") depth += open(tokens[j].raw); }
          if (depth <= 0) i = j; else { raw = t.raw; unclosed++; }
        }
        if (!raw.replace(/<!--[\s\S]*?-->/g, "").trim()) continue;
        const pre = /^\s*<pre\b[^>]*>\n?((?:(?!<\/?pre\b|<img\b)[\s\S])*?)<\/pre>\s*$/i.exec(raw);
        if (pre) {
          flush();
          out.push({ type: "code", code: unescaped(pre[1].replace(/<br\s*\/?>/gi, "\n").replace(/<\/?[a-z][^>]*>/gi, "")).replace(/\n$/, ""), language: /\blang(?:uage-|=["']?)([\w+#-]+)/i.exec(raw.slice(0, raw.indexOf(pre[1])))?.[1] ?? "" });
          continue;
        }
        const made = [];
        let kept = null;
        html(raw, made, s => { kept = s; });
        if (kept !== null) { run += kept; markup ||= kept.match(/<[a-z]/gi)?.length !== kept.match(/<\/[a-z]/gi)?.length; } else { flush(); out.push(...made); }
      } else if (t.type === "heading") {
        flush();
        const rows = [], title = plain(t.tokens).trim();
        if (special(t)) pictures(t.tokens, rows);
        out.push(...rows.filter(b => !title || b.type === "images"));
        if (!title) continue;
        const base = slug(title), n = seen.get(base) ?? 0;
        seen.set(base, n + 1);
        const heading = { type: "heading", depth: t.depth, title, id: n ? `${base}-${n}` : base, markdown: `${"#".repeat(t.depth)} ${special(t) ? rows.filter(b => b.type === "text").map(b => b.markdown).join(" ").replace(/\s*\\?\n\s*/g, " ") : inline(t.text)}` };
        headings.push(heading);
        out.push(heading);
      } else if (t.type === "code") {
        flush();
        out.push({ type: "code", code: t.text, language: /^\S*/.exec(t.lang ?? "")[0] });
      } else if (t.type === "hr") {
        flush();
        out.push({ type: "rule" });
      } else if (aligned(t)) {
        flush();
        out.push({ type: "text", markdown: inline(t.raw), aligned: true });
      } else if (isAlert(t)) {
        flush();
        out.push({ type: "alert", kind: /^\[!(\w+)/.exec(t.text)[1].toLowerCase(), blocks: walk(lex(t.text.replace(/^.*\n?/, ""))) });
      } else if (t.type === "blockquote" && special(t)) {
        flush();
        out.push({ type: "quote", blocks: walk(t.tokens) });
      } else if (t.type === "list" && special(t)) {
        flush();
        out.push({ type: "list", items: t.items.map((item, k) => ({ mark: item.task ? (item.checked ? "☑" : "☐") : t.ordered ? `${t.start + k}.` : "•", blocks: unmarked(item, walk(item.tokens)) })) });
      } else if (["paragraph", "text"].includes(t.type) && special(t)) {
        flush();
        if (t.tokens.some(x => x.type === "html" && /<img\b/i.test(x.raw)) && !t.raw.includes("`") && tagsOf(t.raw).every(tag => SIMPLE.test(tag))) out.push(...walk(lex(fromHtml(t.raw))));
        else if (pictured(t) || t.tokens.some(x => x.type === "link")) pictures(t.tokens, out);
        else run += t.raw;
      } else run += t.raw + (t.type === "text" ? "\n" : "");
      if (top) for (let k = first; k <= i; k++) for (const [a] of bare(tokens[k].raw).matchAll(/<a\b[^>]*>/gi)) for (const id of [attr(a, "id"), attr(a, "name")]) if (id) anchors[id] ??= out.length - (run ? 0 : 1);
    }
    flush();
    return out;
  }

  const tokens = [];
  for (const part of parts) { for (const t of lex(part)) tokens.push(t); yield; }
  const made = yield* walking(tokens, true);
  for (const note of order) notes.set(note, inline(notes.get(note))); // may add notes a note refers to
  if (order.length) made.push({ type: "footnotes", items: order.map((name, i) => ({ n: i + 1, markdown: notes.get(name) })) });
  // Herdr's view gets only what write.js makes of the text.
  const links = [], finish = (b, from, at) => {
    const tokens = lexAll(b[from], named, at);
    const grid = b.aligned && tokens.find(t => t.type === "table");
    if (grid) b.table = table(grid, links);
    if (!b.table) b.html = write(tokens, links, at);
  };
  function* visit(list, top, at = 0) {
    for (const [i, b] of list.entries()) {
      yield;
      b.top = top ?? i;
      if (b.markdown) finish(b, "markdown", at);
      if (b.summary) finish(b, "summary", at);
      if (b.blocks) yield* visit(b.blocks, b.top, at + 1);
      for (const item of b.items ?? []) if (b.type === "list") yield* visit(item.blocks, b.top, at + 1); else finish(item, "markdown", at);
    }
  }
  yield* visit(made);
  return { blocks: made, headings, anchors, links };
}
