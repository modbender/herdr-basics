import { expect, test } from "bun:test";
import { blocks } from "./blocks.js";
import { lex } from "./vendor/markdown-libs.js";
import { table, write } from "./write.js";
const html = (t, links = []) => write(lex(t, {}), links);
// All that Herdr gets for a text.
const given = list => list.flatMap(b => [b, ...given(b.blocks ?? []), ...(b.items ?? []).flatMap(i => i.blocks ? given(i.blocks) : [i])]);
const check = b => { if (b.table && !sure(b.table)) throw new Error(`not sure: ${b.table}`); if (b.html && depth(b.html) > 24) throw new Error("deep"); };
const TAGS = /^<(?:(\/?)(strong|em|u|del|code|mark|h[1-6]|blockquote|pre|ul|ol|li|table|thead|tbody|tr|td|th|div)|(\/?)(a)(?: href="#l:\d+")?|br)>$/;
// Only our tags, closed in order, and how deep they go.
function depth(text) {
  const open = []; let most = 0;
  for (const [tag] of text.matchAll(/<[^>]*>?/g)) {
    const m = TAGS.exec(tag); if (!m) throw new Error(`not ours: ${tag.slice(0, 60)}`);
    const name = m[2] ?? m[4]; if (!name) continue;
    if (!(m[1] || m[3])) most = Math.max(most, open.push(name)); else if (open.pop() !== name) throw new Error(`closes another: ${tag}`);
  }
  if (open.length || />/.test(text.replace(/<[^<>]*>/g, ""))) throw new Error("left open");
  return most;
}
// In a Markdown table all marks but ours are escaped.
const sure = text => text.replace(/&#?\w+;/g, "").split("\n").every((l, i) => i === 1 || !/[!<>$~^]|\]\((?!#l:\d+\))/.test(l.replace(/\\[!-/:-@[-`{-~]/g, "").replace(/`[^`]*`/g, "")));

test("text, lists, quotes and links", () => {
  const links = [];
  expect(html("a **b** _c_ ~~d~~ `e<f>` [g](http://h?a=1&b) &copy; &lt;i&gt; 1 < 2 & 3", links)).toBe('<div>a <strong>b</strong> <em>c</em> <del>d</del> <code>e&lt;f&gt;</code> <a href="#l:0">g</a> &copy; &lt;i&gt; 1 &lt; 2 &amp; 3</div>');
  expect(links).toEqual(["http://h?a=1&b"]);
  expect(html("- a\n- b\n  1. c")).toBe("<ul><li>a</li><li>b<ol><li>c</li></ol></li></ul>");
  expect(html("> q\n>\n> r")).toBe("<blockquote><div>q</div><div>r</div></blockquote>"); expect(html("# T *i*")).toBe("<h1>T <em>i</em></h1>");
  expect(html("a  \nb\nc\\\nd")).toBe("<div>a<br>b c<br>d</div>"); expect(html("| a | b |\n|--|--|\n| `x` | |")).toBe("<table><tr><td>a</td><td>b</td></tr><tr><td><code>x</code></td><td>&nbsp;</td></tr></table>");
  expect(html("\\*a\\* `&copy;`")).toBe("<div>*a* <code>&amp;copy;</code></div>");
});
test("HTML of the file is written anew", () => {
  expect(html('<table><tr><td><a href="u"><img src="http://h/a.png" alt="Ann"></a></td><td align="center"><img src="b.png"></td></tr></table>')).toBe('<table><tr><td><a href="#l:0">Ann</a></td><td><a href="#l:1">picture</a></td></tr></table>');
  expect(html("<table>\n<tr>\n<td>\n\n**x** y\n\n- l\n\n</td>\n</tr></table>\n\nz")).toBe("<table><tr><td><strong>x</strong> y<br>• l</td></tr></table><div>z</div>");
  expect(html("<ul><li>x<li>y</ul>")).toBe("<ul><li>x</li><li>y</li></ul>"); expect(html("made by x\n</sup>\n\nuse `</sup>` and <name> here")).toBe("<div>made by x </div><div>use <code>&lt;/sup&gt;</code> and &lt;name&gt; here</div>");
  expect(html("a <b>x</b><br>y <kbd>K</kbd> <span>z</span> <script>alert()</script>!")).toBe("<div>a <strong>x</strong><br>y <code>K</code> z !</div>");
  expect(html("a <b>x\n\nb")).toBe("<div>a <strong>x</strong></div><div>b</div>"); expect(html("<!-- a > b --><div>x</div>")).toBe("<div>x</div>");
});
test("tables with columns at the right stay Markdown, if their meaning is sure", () => {
  const one = (t, links = []) => table(lex(t, {})[0], links), links = [];
  expect(one("| a | n |\n|---|--:|\n| **b** `c` [d](http://u) | 1.5* |", links)).toBe("| a | n |\n|---|--:|\n| **b** `c` [d](#l:0) | 1\\.5\\* |"); expect(links).toEqual(["http://u"]);
  for (const cell of ["![a](b)", "<b>x</b>", "`a\\|b`", "*a* ".repeat(7), "`` a`b ``"]) expect([cell, one(`| a |\n|--:|\n| ${cell} |`)]).toEqual([cell, null]);
  const [b] = blocks("| a |\n|--:|\n| <b>x</b> |").blocks; expect([b.table, b.html]).toEqual([null, "<table><tr><td>a</td></tr><tr><td><strong>x</strong></td></tr></table>"]);
});
test("what Herdr's parsers would swallow is put where they keep it", () => {
  expect(html("a <b>Note: </b>text")).toBe("<div>a <strong>Note:</strong> text</div>"); expect(html("a<b> x</b>")).toBe("<div>a <strong>x</strong></div>");
  expect(html("<ul><li><p>a</p> tail</li></ul>")).toBe("<ul><li><div>a</div> tail</li></ul>");
  for (const cell of ["", " ", "\n", "<b></b>", "<b> </b>"]) expect([cell, html(`<table><tr><td>h</td><td>${cell}</td><td>q</td></tr></table>`).replace(/<\/?strong>/g, "").replace(" ", "")]).toEqual([cell, "<table><tr><td>h</td><td>&nbsp;</td><td>q</td></tr></table>"]);
  expect(html("<table><tr><td>\u00a0</td><td>a\u3000b</td></tr></table>")).toBe("<table><tr><td>\u00a0</td><td>a\u3000b</td></tr></table>");
  expect(html("a\0&b \x01c")).not.toMatch(/[\0\x01]|&b/);
  expect(html("    a\n      b")).toBe("<pre>a\n  b</pre>"); expect(html("<table><tr><td><pre>a\n  b</pre></td></tr></table>")).toBe("<table><tr><td>a<br>\u00a0\u00a0b</td></tr></table>");
  expect(html("<table><tr><td>\n\n3. x\n4. y\n\n</td></tr></table>")).toContain("3. x<br>4. y"); expect(html("<table><tr><td><ol><li>x<li>y</ol></td></tr></table>")).toContain("1. x<br>2. y");
  expect(html("<table><tr><th>h</th></tr><tr><td>a<table><tr><td>in</td><td>two</td></tr></table></td><td>z</td></tr></table>")).toBe("<table><tr><th>h</th></tr><tr><td>a<br> in two</td><td>z</td></tr></table>");
});
test("lines and spaces in <pre>", () => {
  expect(html("<section><pre>a \n  <b>b </b>c</pre></section>")).toBe("<div><pre>a \n  <strong>b </strong>c</pre></div>"); expect(html("<section><pre>a<b> b</b></pre></section>")).toContain("a<strong> b</strong>");
  expect(html("```\n\nx\n```")).toBe("<pre>\n\nx</pre>"); expect(html("<section><pre>\x01lt;b</pre></section>")).toContain("<pre>lt;b</pre>");
  expect(html("<blockquote><pre>\n\nfoo\n\n</pre></blockquote>\n\nafter")).toMatch(/<\/pre>.*after/);
  for (const cell of ["&#32;", "&#x0a;"]) expect(html(`<table><tr><td>${cell}</td></tr></table>`)).toContain("&nbsp;</td>");
  expect(html("<table><tr><td><pre>a\n b</pre>c\n  d</td></tr></table>")).toMatch(/c d<\/td>/);
});
test("what may not stand inside another", () => {
  expect(html("<a href='u'>x <a href='v'>y</a></a>").match(/<a /g).length).toBe(1); expect(html("x <div>y</div> <p>z</p>")).toBe("<div>x y z</div>");
  expect(html("<p>a<p>b")).toBe("<div>a</div><div>b</div>"); expect(html("a <script>x\n\nb")).toBe("<div>a </div><div>b</div>");
  expect(html("- [x] a\n- [ ] b")).toBe("<ul><li>☑ a</li><li>☐ b</li></ul>"); expect(html("3. a\n4. b")).toBe("<div>3. a</div><div>4. b</div>");
  const most = at => depth(write(lex(r("> ", 15) + "x", {}), [], at)); expect([most(0) > 10, most(20) <= 4]).toEqual([true, true]);
});
const r = (s, n) => s.repeat(n), D = r("(*a", 500) + r("a*)", 500);
test("whatever a file holds, Herdr gets only our tags, never deep", () => {
  const all = ["ftp://x" + D, "$`$ " + D + " `", `| a |\n|--|\n| x | ${D} |`, "- [^a]: " + D, "- " + r("[^a]: ", 500) + "x", r("<section>\n\n", 300), r("<section><!--</section>-->", 300), r('<section title="</section>">', 300), "<?x>\n" + r("<section>\n\n", 300), "a " + r("<b><i>", 60), r("<b></i>", 60), r("<ul><li>", 60), r("<table><tr><td>", 60), r("<div>\n\n- a\n\n", 60), "<b", "<svg><a></svg>", "<a href='x><b><b>'>y</a>", "[a](<x><b><b><b>>)", "<a href=\"&quot;><img src=x>\">z</a>",
    "| !!![a](http://h/x.png) |\n|--|", "cost $`$ ![a](http://h/x.png) `", "| a |\n|--|\n| x | ![a [b]](http://h/x.png) |", "- [^a]: ![a[b]](http://h/x.png)", "`a\n$$\nb`", "![a [b]][r]\n\n[r]: http://h/x.png", "<table><tr><td><image src=http://h/x.png></td></tr></table>", "&lt;img src=x&gt; `&lt;img&gt;`", "<details><summary>![a](b) <img src=c></summary>\n\n> <b>\n\n</details>", "| a |\n|--:|\n| !!![a](http://h/x.png) |"];
  for (const t of all) try { given(blocks(t).blocks).forEach(check); } catch (e) { if (e.message !== "nested too deep") throw new Error(`${t.slice(0, 60)}: ${e.message}`); }
});
test("random texts", () => {
  const bits = ["<b>", "</b>", "<table>", "<tr>", "<td>", "</td>", "</table>", "<ul>", "<li>", "</ul>", "<p>", "</p>", "<a href='x'>", "</a>", "<img src=q>", "![a](b)", "[l](<u v>)", "*", "**", "_", "`", "``", "$", "$$", "~~", "|", "\n|--:|\n", "\n|--|\n", "\n", "\n\n", "- ", "> ", "1. ", "    ", "x", " ", "[^a]", "[^a]: ", "<!--", "-->", "&lt;", "<", ">", "\\", "!", "[", "](", ")", "<details>", "<summary>", "</summary>", "</details>", "\"", "<script>", "</script>", "é", "🚀", "```\n", "# ", "<div align=center>", "</div>", "<pre>", "</pre>", "\x01", "\0", "&#32;", "&#x3c;", "<kbd>", "</kbd>", "<br>"];
  let seed = 7; const pick = () => bits[(seed = (seed * 1103515245 + 12345) % 2147483648) % bits.length];
  for (let n = 0; n < 12000; n++) { const t = Array.from({ length: 4 + n % 40 }, pick).join(""); try { given(blocks(t).blocks).forEach(check); } catch (e) { if (e.message !== "nested too deep") throw new Error(`${JSON.stringify(t)}: ${e.message}`); } }
}, 60000);
