import { expect, test } from "bun:test";
import { blocks, sections } from "./blocks.js";
import { highlight, lex } from "./vendor/markdown-libs.js";
const of = text => blocks(text).blocks.map(({ top, ...b }) => b), types = text => of(text).map(b => b.type);

test("plain text stays in one piece, headings and code stand alone", () => {
  expect(types("a\n\n- b\n- c\n\n| x |\n|--|\n| y |\n")).toEqual(["text"]);
  expect(types("# A\ntext\n\n```js\nx\n```\nend")).toEqual(["heading", "text", "code", "text"]);
  expect(of("```js title\nlet a;\n\n  b\n```")[0]).toEqual({ type: "code", code: "let a;\n\n  b", language: "js" });
  expect(of("````md\n```\nin\n```\n````")[0].code).toBe("```\nin\n```");
});
test("alerts, quotes and lists with code inside", () => {
  expect(of("> [!WARNING]\n> Be careful.")[0]).toMatchObject({ type: "alert", kind: "warning", blocks: [{ type: "text", markdown: "Be careful." }] });
  expect(types("> only a quote")).toEqual(["text"]);
  const [list] = of("1. one\n\n   ```sh\n   x\n   ```\n2. two");
  expect(list.items.map(i => i.mark)).toEqual(["1.", "2."]); expect(list.items[0].blocks[1]).toMatchObject({ code: "x", language: "sh" });
  const [tasks] = of("- [x] done\n- [ ] open\n\n  ```\n  y\n  ```"); expect(tasks.items.map(i => i.mark)).toEqual(["☑", "☐"]);
  expect(tasks.items[0].blocks[0].markdown.trim()).toBe("done");
});
test("pictures", () => {
  expect(of("before ![a](x.png) after").map(b => b.type)).toEqual(["text", "images", "text"]);
  expect(of("[![b](https://s/b.svg)](https://l) ![c](c.png)")[0].images).toEqual([{ src: "https://s/b.svg", alt: "b", width: null, href: "https://l" }, { src: "c.png", alt: "c", width: null, href: null }]);
  const [centred] = of('<p align="center">\n  <a href="https://l"><img src="logo.png" width="60" alt="Logo"></a>\n</p>');
  expect(centred).toMatchObject({ type: "align", align: "center", blocks: [{ type: "images", images: [{ src: "logo.png", width: 60, alt: "Logo", href: "https://l" }] }] });
  expect(of('<div align="center">\n\n# Title\n\ntext\n\n</div>\n\nafter').map(b => b.type)).toEqual(["align", "text"]);
  expect(of("| a |\n|--|\n| ![p](q.png) |")[0].type).toBe("text");
  expect(of("`![a](b.png)` and `<img src=x>`")[0].markdown).toBe("`![a](b.png)` and `<img src=x>`");
});
test("folding sections", () => {
  const [d, after] = of("<details>\n<summary>More <b>here</b></summary>\n\n```sh\nx\n```\n\n</details>\n\nend");
  expect(d).toMatchObject({ type: "details", summary: "More **here**", open: false, blocks: [{ type: "code", code: "x" }] }); expect(after.markdown.trim()).toBe("end");
  expect(of("<details open><summary>S</summary>text</details>")[0]).toMatchObject({ open: true, blocks: [{ type: "text", markdown: "text" }] });
  expect(types("<details><summary>never closed</summary>\n\ntext").length).toBeGreaterThan(0);
});
test("footnotes, emoji, keys and named links", () => {
  const b = of("x[^a] y[^b] z[^a] w[^no]\n\n[^b]: second\n[^a]: word");
  expect(b[0].markdown).toContain("x[¹](#fn:a) y[²](#fn:b) z[¹](#fn:a) w[^no]"); expect(b.at(-1).items).toMatchObject([{ n: 1, markdown: "word" }, { n: 2, markdown: "second" }]);
  expect(of(":rocket: a:b:c `:rocket:` :nope: http://h:80:rocket:")[0].markdown).toBe("🚀 a:b:c `:rocket:` :nope: http://h:80:rocket:");
  expect(of("<kbd>Ctrl</kbd> x<sup>2</sup> H<sub>2</sub>O")[0].html).toBe("<div><code>Ctrl</code> x² H₂O</div>");
  expect(blocks("a [l][1]\n\n```\nc\n```\n\nb\n\n[1]: https://a.b").links).toEqual(["https://a.b"]);
  expect(of("<!-- hidden -->\n\ntext").length).toBe(1);
});
test("heading addresses as on GitHub", () => {
  const { headings } = blocks("# Hello, World! `x`\n## A & B\n## A & B\n\n<h2>Html one</h2>");
  expect(headings.map(h => h.id)).toEqual(["hello-world-x", "a--b", "a--b-1", "html-one"]);
});
test("colours keep every character", () => {
  const code = "const a = `x${1}`; // c\n\n/* two\nlines */ f()"; const lines = highlight(code, "js");
  expect(lines.map(l => l.map(s => s.text).join("")).join("\n")).toBe(code); expect(lines[0][0]).toEqual({ text: "const", scope: "keyword" });
  expect(highlight("x", "nope")).toBe(null);
});
test("code is never lost, whatever surrounds it", () => {
  const bits = ["- a", "> q", "text", "", "<div>", "</div>", "<details>", "</details>", "# h", "![p](q.png)", "  b"]; let seed = 5; const pick = () => bits[(seed = (seed * 1103515245 + 12345) % 2147483648) % bits.length];
  const find = list => list.flatMap(b => b.type === "code" ? [b.code] : [...find(b.blocks ?? []), ...(b.type === "list" ? b.items.flatMap(i => find(i.blocks)) : []), ...(b.markdown ? [b.markdown] : [])]);
  for (let n = 0; n < 3000; n++) { const t = [...Array.from({ length: 6 }, pick), "", "```", "KEEP", "```", "", ...Array.from({ length: 4 }, pick)].join("\n"); expect(find(blocks(t).blocks).join("\n")).toContain("KEEP"); }
});
test("HTML elements back to back", () => {
  const b = of('<p align="center"><img src="a.png"></p>\n<h1 align="center">T</h1>\n<p align="center">words <b>here</b></p>');
  expect(b.map(x => [x.type, x.blocks[0].type])).toEqual([["align", "images"], ["align", "heading"], ["align", "text"]]); expect(b[2].blocks[0].markdown.trim()).toBe("words **here**");
  expect(of("<div><div>a</div>b</div>").length).toBe(1);
});
test("reading in parts gives the same page", () => {
  const long = Array.from({ length: 40 }, (_, i) => `Paragraph ${i} ${"word ".repeat(60)}`).join("\n\n");
  const t = `# A\n\`\`\`\n# not a heading\n\`\`\`\n<!--\n# hidden\n-->\n<div align="center">\n\n## B\n\n</div>\n\n- a\n\n  \`\`\`\n  # code\n  \`\`\`\n\n${long}\n\n![p][pic] [l][Far Away]\n\n## C\n[pic]: x.png\n[far away]: https://a.b "t"`;
  const parts = sections(t); expect(parts.length).toBeGreaterThan(4); expect(parts.join("")).toBe(t);
  const { blocks: b, headings } = blocks(t); expect(headings.map(h => h.title)).toEqual(["A", "B", "C"]);
  expect(JSON.stringify(b)).toContain('"src":"x.png"'); expect(JSON.stringify(b)).not.toContain("hidden"); expect(b.filter(x => x.type === "code")[0].code).toBe("# not a heading");
});
test("code in a quote, a list or deep indentation doesn't upset what follows", () => {
  const b = of("> [!TIP]\n> ```\n> x\n> ```\n\n```\n# comment\nnpm i\n```\n\nafter\n\n## Next");
  expect(b.map(x => x.type)).toEqual(["alert", "code", "text", "heading"]); expect(b[1].code).toBe("# comment\nnpm i");
  expect(types("    ```\n\n# A\n\n```\n# c\n```\n\n# B")).toEqual(["code", "heading", "code", "heading"]);
  expect(types("- a\n  ```\n  x\n\n# A")).toEqual(["list", "heading"]);
  expect(of("- a\n\n  # in\n\n      code")[0].items[0].blocks.map(x => x.type)).toEqual(["text", "heading", "code"]);
  expect(of("0. a\n\n   ```\n   x\n   ```\n1. b")[0].items.map(i => i.mark)).toEqual(["0.", "1."]);
});
test("plain text in HTML stays plain, and markup in code stays code", () => {
  expect(types("<div>\n# x\n</div>")).toEqual(["text"]); expect(of("<div>\n# x\n</div>")[0].markdown.trim()).toBe("\\# x");
  expect(of("<p align=\"center\">\n1. x\n- y</p>")[0].blocks.map(x => x.type)).toEqual(["text"]);
  expect(types("<table><tr><td><pre>\n# install\nx</pre></td></tr></table>\n\n# A")).toEqual(["text", "heading"]);
  const d = of("<details><summary>S</summary>\n\nUse `</details>` to close.\n\n```html\n</details>\n```\n\nend\n\n</details>\n\nafter");
  expect(d.map(x => x.type)).toEqual(["details", "text"]); expect(d[0].blocks.map(x => x.type)).toEqual(["text", "code", "text"]); expect(d[0].blocks[1].code).toBe("</details>");
  expect(of("<img src=\"a.png\"> Use `<br>` and `<b>x</b>`").at(-1).markdown).toContain("Use `<br>` and `<b>x</b>`");
  expect(of("![i](a.png) - description")[1].markdown).toBe("\\- description"); expect(of("![i](a.png) 1. x")[1].markdown).toBe("1\\. x");
});
test("a lazy picture's real address", () => { expect(of('<img data-src="lazy.png" src="real.png">')[0].images[0].src).toBe("real.png"); });
test("footnotes of more than a line, and names only where they are used", () => {
  const b = of("a[^1] b[^x y] c[^2]\n\n[^1]: one\n    - p\n    - q\n\n    more [l][r]\n[^2]: two\nstill two\n\nend\n\n[r]: https://r\n[s]: https://s");
  expect(b.map(x => x.type)).toEqual(["text", "footnotes"]);
  expect(b[1].items.map(i => i.markdown)).toEqual(["one\n- p\n- q\n\nmore [l][r]", "two\nstill two"]);
  expect(JSON.stringify(b)).not.toContain("https://s"); expect(b[0].markdown).toContain("end");
  expect(of("`[^1]: x`\n\n```\n[^1]: in code\n```")[1].code).toBe("[^1]: in code");
});
test("anchors by name", () => {
  expect(blocks('# A\n\ntext\n\n<a name="foo"></a>\n## B\n\n```\n<a name="no">\n```\n\n<a id="bar"></a>').anchors).toEqual({ foo: 1, bar: 4 });
});
const n = 60, lines = (to, line) => Array.from({ length: to }, (_, i) => line(i)).join("\n");
test("text that nests too deep is refused", () => {
  for (const t of ["> ".repeat(n) + "x", ">".repeat(n) + "x", "- ".repeat(n) + "x", "1. ".repeat(n) + "x", "> - ".repeat(20) + "x", lines(n, i => " ".repeat(2 * i) + "- x"), lines(n, i => " ".repeat(2 * i) + "- x\n"),
    "*a x_ ".repeat(n) + "a* ".repeat(n), "<p>\n<!---->\n\n" + "> ".repeat(1000) + "x", "<details><summary>S</summary>\n\n" + "- ".repeat(n) + "x\n\n</details>", "<details>\n\n".repeat(70) + "x" + "\n\n</details>".repeat(70), "<details>\n\n".repeat(20) + "- ".repeat(20) + "x" + "\n\n</details>".repeat(20),
    "x[^a]\n\n[^a]: " + "- ".repeat(300) + "x", "> [!NOTE]\n> " + "> ".repeat(n) + "x", "- a\n\n  ```\n  c\n  ```\n\n  " + "> ".repeat(23) + "- x"]) expect(() => { blocks(t); throw new Error(`read: ${t.slice(0, 40)}`); }).toThrow("nested too deep");
});
test("ordinary text that only looks nested is formatted", () => {
  for (const t of ["> > > x", "- a\n  - b\n    - c\n- d\n".repeat(50), "**a** _b_ ".repeat(99), "*".repeat(300), "-".repeat(300), "- - - - - -", "char *name;\n".repeat(n), "_part.scss\n".repeat(n), "*.ext\n".repeat(n), "def f(*args, **kw)\n".repeat(n), "`Box<A>` ".repeat(99), "```\n" + "Vec<String>\n".repeat(99) + "```", "[![a](b)](c) ".repeat(99)]) expect(blocks(t).blocks.length).toBeGreaterThan(0);
});
test("nested code in a template", () => { for (const [c, l] of [["`${".repeat(2000), "js"], ["/*".repeat(2000), "rust"]]) expect(highlight(c, l).flat().map(s => s.text).join("")).toBe(c); });
test("colours inside a tag or another language", () => {
  expect(highlight('<a href="x">', "html").flat().filter(s => s.scope).map(s => `${s.scope}:${s.text}`)).toEqual(["tag:<", "name:a", "tag: ", "attr:href", "tag:=", 'string:"x"', "tag:>"]);
});
test("no text takes long", () => {
  for (const t of ["<div>" + "word ".repeat(400) + "<ul><li>x</li></ul></div>", "<!-- a -->".repeat(400) + "<b>", "<div>\n\n".repeat(3000), Array.from({ length: 200 }, (_, i) => "`".repeat(i + 1)).join(" x "), "[".repeat(8000), "> ".repeat(20) + "x", "- ".repeat(20) + "x"]) {
    const start = performance.now(); blocks(t); expect(performance.now() - start).toBeLessThan(2000);
  }
}, 60000);

test("the writer's text at each depth, and lines", () => {
  const sup = of('<p align="center">\n<sup>\n<a href="u">x</a> y\n</sup>\n</p>'); expect(JSON.stringify(sup)).toContain('#l:0'); expect(JSON.stringify(sup.map(b => b.blocks?.map(x => x.html)))).not.toContain("](");
  expect(of("<pre>a\n  b &lt;c&gt;\n    <b>d</b></pre>")[0]).toMatchObject({ type: "code", code: "a\n  b <c>\n    d" }); expect(of('<pre lang="js"><code>x</code></pre>')[0]).toMatchObject({ code: "x", language: "js" });
  expect(of("- a\n\n  | x | n |\n  |--|--:|\n  | 1 | 2 |")[0].items[0].blocks[1].table).toContain("|--:|"); expect(of("a\n\n***\n\nb").map(b => b.type)).toEqual(["text", "rule", "text"]);
  expect(of("<details><summary>a <b>b</b></summary>\n\nx\n\n</details>")[0].html).toContain("<strong>b</strong>");
  const long = of("words in a line.\n\n".repeat(2000)); expect(long.length).toBeGreaterThan(3); expect(Math.max(...long.map(b => b.markdown.length))).toBeLessThan(7000);
  const open = of("<section>\n\n" + "words in a line.\n\n".repeat(1000) + "</section>"); expect(open.length).toBe(1);
  const deep = b => b.blocks ? deep(b.blocks[0]) : b.html, held = (s, n) => s.repeat(n); expect((deep(of(held("> [!NOTE]\n> a\n\n", 1) + "x")[0]))).toContain("a");
});
test("how deep a block stands counts for the text in it", () => {
  const held = n => Array.from({ length: n }).reduce(t => `> [!NOTE]\n${t.replace(/^/gm, "> ")}`, "<b><i>".repeat(40) + "x");
  const most = (b, at = 0) => b.blocks ? Math.max(...b.blocks.map(x => most(x, at + 1))) : at + Math.max(0, ...[...(b.html ?? "").matchAll(/<(\/?)\w+>/g)].reduce((out, [, end]) => [...out, (out.at(-1) ?? 0) + (end ? -1 : 1)], []));
  const flat = most(of(held(0))[0]); expect(flat).toBeGreaterThan(5); for (const n of [3, 8]) expect([n, most(of(held(n))[0])]).toEqual([n, flat]);
});
test("line breaks at an end, frames and HTML between long text", () => {
  const all = list => list.map(b => `${b.html ?? ""}${all(b.blocks ?? [])}`).join("");
  for (const t of ["<p align=center>Thanks to:<br><br>\n\nx</p>", "<p>a<br></p>", "<p><img src=a.png><br>a<br><img src=b.png></p>", "<div>a<br>\n\n<h2>T</h2></div>"]) expect([t, all(of(t)).includes("\\")]).toEqual([t, false]);
  expect(all(of("<p align=center>\n  <em>\n    a\n    b\n  </em>\n  <br />\n  <b> c </b>\n</p>"))).toBe("<div><em>a b</em> <br><strong>c</strong> </div>");
  expect(all(of("<div>a<br>\nb<img src=q></div>"))).toContain("a<br>b");
  expect(all(of('<p align="center">\n<kbd>\n<a href="u">x</a> y\n</kbd>\n</p>'))).toContain('<a href="#l:0">x</a> y'); expect(all(of("<p align=center><kbd>Ctrl</kbd></p>"))).toContain("<code>Ctrl</code>");
  expect(of("<table><tr><td>a</td></tr></table>\n\n" + "Some words here.\n\n".repeat(2000)).length).toBeGreaterThan(3);
  expect(of("<pre>&constructor; &#xD800; &lt;</pre>")[0].code).toBe("&constructor; &#xD800; <"); expect(of("- a\n\n  <pre>\n  x\n    y\n  </pre>")[0].items[0].blocks[1]).toMatchObject({ type: "code", code: "x\n  y" });
});
test("a title with a picture shows once", () => {
  const shown = t => blocks(t).blocks.map(b => b.html ?? b.type);
  expect(shown("# quick ![b](b.png) *and* [l](u)")).toEqual(["images", '<h1>quick <em>and</em> <a href="#l:0">l</a></h1>']); expect(shown("# ![b](b.png)")).toEqual(["images"]);
  expect(shown("<h1 align=center><img src=q.png><br>Title</h1>").length).toBe(1); expect(JSON.stringify(blocks("<h1 align=center><img src=q.png><br>Title</h1>").blocks).match(/<h1>Title/g).length).toBe(1);
});
test("a backslash of the file stays, one for a break goes", () => {
  const all = list => list.map(b => `${b.html ?? b.code ?? ""}${all(b.blocks ?? [])}`).join("");
  expect(all(of("<p align=center>\nInstall to C:\\dir\\\n</p>"))).toContain("C:\\dir\\"); expect(all(of("<div align=center>\n\n~~~\nrun \\\n\nx\n~~~\n\n</div>"))).toContain("run \\");
  expect(all(of("<div align=center>\n\na<br>\n## b\n\n</div>"))).not.toContain("\\"); expect(all(of("**a  \n![p](p.png)**"))).toBe("<div><strong>a</strong></div>");
  expect(all(of("<p align=center><em><strong> A </strong></em></p>"))).toMatch(/^<div>\s*<(em|strong)><(em|strong)>A<\/\2><\/\1>\s*<\/div>$/);
  const key = all(of("<div align=center>\n\n[<kbd> <br> Install <br> </kbd>](u)\n\n</div>")); expect([key.includes("<code>"), key.includes("Install"), key.includes("\\")]).toEqual([true, true, false]);
});
test("pictures inside bold text", () => {
  const b = of("**a [l](u) ![p](p.png) b** and *![q](q.png)*"); expect(b.map(x => x.type)).toEqual(["text", "images", "text", "images"]);
  expect([b[0].html, b[2].html]).toEqual(['<div><strong>a <a href="#l:0">l</a></strong></div>', "<div><strong>b</strong> and</div>"]);
  expect(of("~~a *b ![p](p.png)*~~").map(x => x.html ?? x.type)).toEqual(["<div><del>a <em>b</em></del></div>", "images"]);
});
test("links left open cost little", () => { const t0 = performance.now(); of("[a](".repeat(1000)); expect(performance.now() - t0).toBeLessThan(2000); }, 60000);
