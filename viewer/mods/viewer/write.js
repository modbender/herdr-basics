// Text for Herdr's view, written anew (tested by write.test.js). Herdr draws it with parsers of its own, which read some
// texts differently from ours; deep nesting ends the whole app there, and a picture makes them ask its server. So
// nothing of the file reaches them as markup: all its characters are escaped, and every tag is one of these here.
import { MOST } from "./vendor/markdown-libs.js";

const INLINE = { a: "a", b: "strong", strong: "strong", i: "em", em: "em", cite: "em", dfn: "em", var: "em", u: "u", ins: "u", s: "del", strike: "del", del: "del", code: "code", kbd: "code", samp: "code", tt: "code", mark: "mark" };
const BLOCK = { ...Object.fromEntries("p h1 h2 h3 h4 h5 h6 blockquote pre ul ol li table thead tbody tr td th".split(" ").map(tag => [tag, tag])), tfoot: "tbody",
  ...Object.fromEntries("address article aside body center caption dd details dialog div dl dt fieldset figcaption figure footer form header html legend main nav section summary".split(" ").map(tag => [tag, "div"])) };
// Only for looks, or nothing to show.
const DROPPED = /^(?:abbr|bdi|bdo|big|col|colgroup|data|font|hr|link|meta|picture|q|small|source|span|sub|sup|svg|time|wbr)$/;
// What ends by itself when the next one begins.
const ENDS = { li: ["li"], tr: ["tr", "td", "th"], td: ["td", "th"], th: ["td", "th"], thead: ["tr", "td", "th", "thead", "tbody"], tbody: ["tr", "td", "th", "thead", "tbody"] };
const TAG = /<!--[\s\S]*?(?:-->|$)|<[?!][^>]*>|<(\/?)([a-z][\w:-]*)((?:\s+[\w:@.-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>=`]+))?)*)\s*\/?>/gi;
const ENTITY = /&(?=(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z][a-z\d]{1,31});)/gi;
const own = (map, key) => Object.hasOwn(map, key) ? map[key] : undefined;
export const attr = (tag, name) => new RegExp(`(?<![\\w-])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag)?.slice(1).find(v => v !== undefined) ?? "";

const SPACE = /[ \t\n\r\f]+/g; // not the no-break and wide ones
const safe = text => text.replace(/\0/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// In text `&copy;` and the like stay what they are; in code they don't.
const keep = text => safe(text.replace(/[\0\x01]/g, "").replace(ENTITY, "\x01")).replace(/\x01/g, "&");
const code = text => safe(text).replace(SPACE, " ");
const escaped = text => keep(text).replace(SPACE, " ");
const BLANK = /^(?:[ \t\n\r\f]|&#(?:0*(?:9|10|12|13|32)|x0*(?:9|a|c|d|20));)*$/i;
const STARTS = new RegExp(`^<(?:${[...new Set(Object.values(INLINE))].join("|")})\\b`);

class Writer {
  constructor(links, level) { Object.assign(this, { links, level, parts: [], open: [], floor: 0, skip: null, nested: 0, count: 0, blank: false }); }

  get top() { return this.open.at(-1); }
  get last() { return this.parts.at(-1) ?? ""; }
  get inCell() { return this.open.some(tag => tag === "td" || tag === "th"); }
  get inPre() { return this.open.includes("pre"); }

  push(tag, attributes = "") {
    if (this.level + this.open.length >= MOST) return false;
    this.open.push(tag);
    this.parts.push(`<${tag === "p" ? "div" : tag}${attributes}>`); // text right after a </p> would run into it
    if (tag === "td" || tag === "th") this.blank = true;
    return true;
  }

  pop() {
    const tag = this.open.pop(), cell = tag === "td" || tag === "th";
    if (cell && this.blank) this.parts.push("&nbsp;"); // Herdr leaves out an empty cell, and the next ones move up
    // It also drops a space at the end of bold text and the like, so that goes behind it.
    const after = INLINE[tag] && !this.inPre && /^[^<].* $|^ $/.test(this.last);
    if (after) this.parts.push(this.parts.pop().slice(0, -1));
    this.parts.push(`</${tag === "p" ? "div" : tag}>`);
    if (after) this.parts.push(" ");
  }

  // Tables and lists hold only their own parts.
  place() {
    if (/^(?:table|thead|tbody)$/.test(this.top)) this.push("tr");
    if (this.top === "tr") this.push("td");
    if (/^[uo]l$/.test(this.top)) this.push("li");
  }

  text(text) {
    if (this.skip || !text) return;
    const words = text !== "<br>" && !BLANK.test(text);
    if (words) this.place(); else if (/^(?:table|thead|tbody|tr|ul|ol)$/.test(this.top)) return;
    if (words) this.blank = false;
    if (text[0] === " " && !this.inPre && STARTS.test(this.last)) { // as at the end
      let at = this.parts.length;
      while (at && STARTS.test(this.parts[at - 1])) at--;
      this.parts.splice(at, 0, " ");
      text = text.slice(1);
    }
    if (text) this.parts.push(text);
  }

  // Lines and indents kept. In a cell, which holds only text, by hand.
  exact(text, as) {
    if (!this.inCell) { this.text(as(text)); return; }
    text.split("\n").forEach((line, i) => { if (i) this.text("<br>"); this.text(as(line.replace(/\t/g, "    ").replace(/^ +| {2,}/g, gap => "\u00a0".repeat(gap.length)))); });
  }

  // Blocks in a cell are lines: Herdr's tables hold only text.
  line(tag) {
    if (!this.blank && this.last !== "<br>") this.parts.push("<br>");
    if (tag === "ul" || tag === "ol") this.count = tag === "ol" ? 1 : 0;
    if (tag === "li") this.text(this.count ? `${this.count++}. ` : "• ");
  }

  // Runs `fill` inside `tag`; whatever HTML is left open in there ends with it.
  wrap(tag, fill, attributes) {
    const { floor, skip, nested } = this;
    if (skip) return;
    if (!/^(?:li|t\w*)$/.test(tag)) this.place();
    if (BLOCK[tag] && this.inCell) { this.line(tag); fill(); return; }
    if (!this.push(tag, attributes)) { fill(); return; } // flat from here on
    this.floor = this.open.length;
    fill();
    while (this.open.length > this.floor) this.pop();
    Object.assign(this, { floor, skip, nested });
    this.pop();
  }

  // The address itself stays here: page.js looks it up by its number.
  link(href, fill) {
    if (!href || this.open.includes("a")) fill(); else this.wrap("a", fill, ` href="#l:${this.links.push(href) - 1}"`);
  }

  html(raw, inline) {
    let at = 0;
    const words = text => { if (this.inPre || this.lines) this.exact(text, keep); else this.text(escaped(text)); };
    for (const m of raw.matchAll(TAG)) {
      words(raw.slice(at, m.index));
      at = m.index + m[0].length;
      if (m[2]) this.tag(m[0], Boolean(m[1]), m[2].toLowerCase(), inline);
    }
    words(raw.slice(at));
    this.lines = false;
    if (!inline && this.open.lastIndexOf("pre") >= this.floor) this.end("pre"); // its end may come as text
  }

  tag(raw, end, name, inline) {
    if (/^(?:script|style|title)$/.test(name)) { this.skip = end ? null : name; return; }
    if (this.skip) return;
    if (name === "br") { this.text("<br>"); return; }
    if (name === "img" || name === "image") {
      const alt = escaped(attr(raw, "alt")).trim() || "picture";
      this.link(attr(raw, "src"), () => this.text(alt));
      return;
    }
    const block = own(BLOCK, name), tag = own(INLINE, name) ?? block;
    if (!tag) { if (!DROPPED.test(name)) this.text(escaped(raw)); return; }
    if (block && inline) return;
    const ofTable = block && /^t/.test(tag);
    if (ofTable && (this.nested || (tag === "table" && !end && this.inCell))) { // a table in a cell: its rows are lines
      if (tag === "table") this.nested += end ? -1 : 1; else if (!end && tag === "tr") this.line(); else if (!end && !/^t[hb][eo]/.test(tag)) this.text(" ");
      return;
    }
    if (block && !ofTable && this.inCell) { if (tag === "pre") this.lines = !end; if (!end) this.line(tag); return; }
    if (end) { this.end(tag); return; }
    for (const ends of own(ENDS, tag) ?? []) if (this.within(ends, tag)) this.end(ends);
    if (ofTable) {
      if (!(tag === "table" ? /(?:)/ : tag === "tr" ? /^(?:table|thead|tbody)$/ : tag === "td" || tag === "th" ? /^tr$/ : /^table$/).test(this.top)) return;
    } else if (tag === "li" && !/^[uo]l$/.test(this.top)) { this.parts.push("<br>"); return; }
    if (tag !== "li" && (tag === "table" || !ofTable)) this.place();
    if (block && this.top === "p") this.end("p");
    if (tag !== "a") this.push(tag);
    else if (attr(raw, "href") && !this.open.includes("a") && this.push("a", ` href="#l:${this.links.length}"`)) this.links.push(attr(raw, "href"));
  }

  // Is `tag` open, in the same table or list as what comes now?
  within(tag, next) {
    const at = this.open.lastIndexOf(tag);
    return at >= this.floor && !this.open.slice(at).some(t => next === "li" ? /^[uo]l$/.test(t) : t === "table");
  }

  end(tag) {
    const at = this.open.lastIndexOf(tag);
    if (at >= this.floor) while (this.open.length > at) this.pop();
  }

  inline(tokens) { this.tokens(tokens, true); }

  list(t) {
    const fill = item => { if (item.task) this.text(item.checked ? "☑ " : "☐ "); this.tokens(item.tokens); };
    // Herdr's HTML lists begin at 1.
    if (t.ordered && t.start !== 1 && !this.inCell) t.items.forEach((item, i) => this.wrap("div", () => { this.text(`${t.start + i}. `); fill(item); }));
    else this.wrap(t.ordered ? "ol" : "ul", () => { if (this.inCell && t.ordered) this.count = t.start; for (const item of t.items) this.wrap("li", () => fill(item)); });
  }

  tokens(tokens, inline) {
    for (const t of tokens ?? []) {
      switch (t.type) {
        case "paragraph": this.wrap("p", () => this.inline(t.tokens)); break;
        case "heading": this.wrap(`h${t.depth}`, () => this.inline(t.tokens)); break;
        case "text": if (t.tokens) this.inline(t.tokens); else this.text(escaped(t.text)); break;
        case "escape": this.text(escaped(t.text)); break;
        case "blockquote": this.wrap("blockquote", () => this.tokens(t.tokens)); break;
        case "list": this.list(t); break;
        case "table":
          if (this.inCell) { for (const row of [t.header, ...t.rows]) { this.line(); row.forEach((cell, i) => { if (i) this.text(" | "); this.inline(cell.tokens); }); } break; }
          this.wrap("table", () => { for (const row of [t.header, ...t.rows]) this.wrap("tr", () => { for (const cell of row) this.wrap("td", () => this.inline(cell.tokens)); }); });
          break;
        // A line end right after <pre> doesn't count.
        case "code": this.wrap("pre", () => this.exact(t.text.startsWith("\n") && !this.inCell ? `\n${t.text}` : t.text, safe)); break;
        case "strong": case "em": case "del": this.wrap(t.type, () => this.inline(t.tokens)); break;
        case "codespan": this.wrap("code", () => this.text(code(t.text))); break;
        case "br": this.text("<br>"); break;
        case "link": this.link(t.href, () => this.inline(t.tokens)); break;
        case "image": this.link(t.href, () => this.text(escaped(t.text) || "picture")); break;
        case "html": this.html(t.raw, inline); break;
      }
    }
  }
}

// What marked read, as HTML. `links` gets the addresses; `level`: how deep this stands on the page.
export function write(tokens, links, level = 0) {
  const w = new Writer(links, level);
  w.tokens(tokens);
  while (w.open.length) w.pop();
  return w.parts.join("");
}

// A table whose columns stand at the right or in the middle, which Herdr draws only from Markdown. null: not one of
// plain words, code, links and a little bold text, whose meaning is sure in any parser.
export function table({ header, rows, align }, links) {
  const found = [];
  let marks = 0;
  const text = s => s.replace(/\0/g, "").replace(SPACE, " ").split(/(&(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z][a-z\d]{1,31});)/i).map((part, i) => i % 2 ? part : part.replace(/[!-/:-@[-`{-~]/g, "\\$&")).join("");
  const plain = tokens => tokens.map(t => {
    if (t.type === "text" && !t.tokens || t.type === "escape") return text(t.text);
    if (t.type === "codespan" && /^[^`|\\\n$]+$/.test(t.text) && t.text.trim()) return `\`${t.text}\``;
    if (t.type === "link" && !t.tokens.some(x => x.type === "link") && t.href) { const at = links.length + found.push(t.href) - 1; return `[${plain(t.tokens)}](#l:${at})`; }
    if ((t.type === "strong" || t.type === "em") && ++marks <= 6) { const mark = t.raw[0].repeat(t.type === "em" ? 1 : 2); return mark + plain(t.tokens) + mark; }
    throw null;
  }).join("");
  const row = cells => `| ${cells.map(cell => { marks = 0; return plain(cell.tokens); }).join(" | ")} |`;
  try {
    const lines = [row(header), `|${align.map(a => a === "right" ? "--:" : a === "center" ? ":-:" : "---").join("|")}|`, ...rows.map(row)];
    links.push(...found);
    return lines.join("\n");
  } catch (e) { if (e !== null) throw e; return null; }
}
