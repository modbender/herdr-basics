import { expect, mock, test } from "bun:test";
const disk = new Map(), calls = [], bag = {}; const drafts = () => Object.keys(bag["viewer.drafts"] ?? {});
class EditorState {
  static new(o) { const s = new EditorState(); s.text = o.value; s.readonly = o.readonly; return s; }
  value() { return this.text; } set_value(v) { this.text = v; } on(_n, f) { this.change = f; } selected_range() { return { start: 0, end: 0 }; }
  set_selected_range(r) { this.range = r; } focus() {} release() {}
}
let screen = "see D:/a b/v.mp4 and D:/p/y.js:7", panes = null, at = "t1", live = ["t1", "t2"], hold = null, copies = [], copyGate = null, dropped = 0, top = null, same0 = false, made = [], bytes = new TextEncoder().encode("GIF89a"), platform = "windows";
// An element that notes what is drawn in it.
const drawn = (kind, text) => { const n = { kind, text, set: {}, kids: [] }, el = new Proxy(n, { get: (_, k) => k === "node" ? n : typeof k !== "string" ? undefined : (...a) => {
  if (k === "child") n.kids.push(a[0]); else if (k === "children") n.kids.push(...a[0]); else if (k === "when") { if (a[0]) a[1](el); } else n.set[k] = a; return el; } }); return el; };
const texts = el => { const n = el?.node; return n ? [...(n.kind === "div" ? [] : [n]), ...n.kids.flatMap(texts)] : []; };
mock.module("gpui-kit", () => ({ View: class {}, div: () => drawn("div"), svg: () => drawn("div"), image: () => drawn("image") }));
mock.module("gpui-base", () => ({ h_flex: () => drawn("div"), v_flex: () => drawn("div"), Editor: { new: () => drawn("editor") }, EditorState, TextView: { html: (_k, text) => drawn("html", text), markdown: (_k, text) => drawn("markdown", text) }, ScrollHandle: { new: () => ({ release() {}, scroll_to_item() {}, offset: () => ({ x: 0 }), viewport_size: () => ({ width: 0 }) }) } }));
mock.module("fs/promises", () => ({ mkdir: async () => {}, readFile: async () => bytes, writeFile: async () => {}, unlink: async () => {}, rmdir: async () => {}, readdir: async p => { if (/data\/viewer$/.test(p)) dropped++; return []; } }));
mock.module("herdr", () => ({ checking: () => true, exec: async (...a) => { copies.push(a); await copyGate?.(); return { code: same0 && a[1].includes("/L") ? 0 : 1, stdout: "" }; }, nextCommand() {}, props: () => ({ tab: at }), settings: () => ({}), theme: () => ({}),
  window: () => ({ platform }), appHome: () => "C:/none", shared: k => bag[k], setShared: (k, v) => { bag[k] = v; }, focused: () => null, layout: () => top, panes: () => panes ?? live.map(tab => ({ mod: "viewer", tab, pane: "p-" + tab })),
  terminalRows: () => ({ rows: [{ cells: [...screen].map(text => ({ text })), wrapped: false }] }),
  spaces: () => [{ tabs: live.map(id => ({ id })) }], run: (...a) => calls.push(a), notify: n => notes.push(n.title),
  readTextFile: async p => { if (hold?.path === p) await hold.wait; const v = disk.get(p); if (v instanceof Error) throw v; return v ?? null; },
  writeTextFile: async (p, text, was) => { if ((disk.get(p) ?? null) !== was) throw new Error("stale"); disk.set(p, text); } }));
const { default: Viewer } = await import("./main.js"); const { ask, hidden, labels, opened } = await import("./file-tabs.js");
const { handleLink } = await import("./link.js"); const { Page } = await import("./page.js"); const { blocks } = await import("./blocks.js");
const jobs = [], web = [], notes = [];
const cx = { open_url: u => web.push(u), spawn: f => { jobs.push(f(cx)); }, notify() {}, focus_handle: () => ({ focus() {} }), sleep: async () => {}, timer: { after() {}, every() {} } };
const settle = async () => { while (jobs.length) await jobs.pop(); };
const make = async path => { const v = new Viewer(); v.init({}, cx); v.open({ path, at: 1 }, cx); await settle(); return v; };
const type = (v, text) => { v.code.text = text; v.code.change({}, cx); };

test("saves with the file's own line endings", async () => {
  disk.set("a", "x\r\ny\r\n");
  const v = await make("a");
  type(v, "x\nz\n"); v.save(cx); await settle();
  expect(disk.get("a")).toBe("x\r\nz\r\n");
  expect(v.dirty).toBe(false);
});
test("never saves over a change made elsewhere unless told to", async () => {
  disk.set("b", "one");
  const v = await make("b");
  type(v, "mine"); disk.set("b", "agent"); v.save(cx); await settle();
  expect(disk.get("b")).toBe("agent"); expect(v.conflict).toBe("changed"); expect(v.dirty).toBe(true);
  v.save(cx, { over: true }); await settle();
  expect(disk.get("b")).toBe("mine"); expect(v.conflict).toBe(null);
});
test("unsaved text survives closing", async () => {
  disk.set("c", "old"); let v = await make("c"); type(v, "draft"); v.keepDraft();
  v = await make("c");
  expect(v.code.value()).toBe("draft"); expect(v.dirty).toBe(true);
  disk.set("c", "agent"); v.save(cx); await settle();
  expect(disk.get("c")).toBe("agent"); expect(v.conflict).toBe("changed");
  v.reload(cx); await settle();
  expect(v.code.value()).toBe("agent"); expect(drafts()).toEqual([]);
});
// What a click in the tabs does: the pane draws itself, sees the request and follows it.
const ui = async (v, more) => { if (more) ask(at, more); v.render(cx); await settle(); v.render(cx); await settle(); };
const tabs = async (...files) => { bag["viewer.open"] = {}; bag["viewer.drafts"] = {}; for (const f of files) if (!disk.has(f)) disk.set(f, "text of " + f); ask(at, { files, path: files[0] }); const v = new Viewer(); v.init({}, cx); await ui(v); return v; };
const state = v => [v.path, v.code?.value(), v.dirty, opened(at)?.files ?? []];
test("each file's tab keeps its editor, its text and its mode", async () => {
  const v = await tabs("T/a", "T/b.md"), { code } = v; type(v, "mine");
  await ui(v, { path: "T/b.md" }); expect(state(v)).toEqual(["T/b.md", "text of T/b.md", false, ["T/a", "T/b.md"]]); v.reading = false; const page = v.page;
  await ui(v, { path: "T/a" }); expect(state(v).slice(0, 3)).toEqual(["T/a", "mine", true]); expect([v.code === code, v.page]).toEqual([true, null]); expect(disk.get("T/a")).toBe("text of T/a");
  await ui(v, { path: "T/b.md" }); expect([v.reading, v.page === page]).toEqual([false, true]);
  disk.set("T/a", "agent"); await ui(v, { path: "T/a" }); v.save(cx); await settle(); expect([v.conflict, disk.get("T/a")]).toEqual(["changed", "agent"]);
  await ui(v, { path: "T/b.md" }); expect(v.conflict).toBe(null); disk.set("T/b.md", "new"); await ui(v, { path: "T/a" }); await ui(v, { path: "T/b.md" }); expect(v.code.value()).toBe("new");
});
test("closing a tab: unsaved text asks first, its neighbour comes up, the last one closes the pane", async () => {
  const v = await tabs("U/a", "U/b", "U/c"); type(v, "mine"); await ui(v, { path: "U/c" });
  await ui(v, { close: "U/b" }); expect(state(v)).toEqual(["U/c", "text of U/c", false, ["U/a", "U/c"]]);
  await ui(v, { close: "U/a" }); expect(state(v)).toEqual(["U/a", "mine", true, ["U/a", "U/c"]]); expect(v.closing).toBe("U/a");
  await ui(v, { path: "U/c" }); expect(v.closing).toBe(null); await ui(v, { close: "U/a" });
  v.save(cx); await settle(); await ui(v); expect(disk.get("U/a")).toBe("mine"); expect(state(v)).toEqual(["U/c", "text of U/c", false, ["U/c"]]);
  calls.length = 0; panes = [{ mod: "viewer", tab: "t1", pane: "p-t1" }, { terminal: "t", tab: "t1", pane: "p0" }]; type(v, "gone"); await ui(v, { close: "U/c" }); expect(calls).toEqual([]); v.discard(); await settle();
  expect(calls).toEqual([["pane.close", { pane: "p-t1" }]]); expect([disk.get("U/c"), drafts(), opened(at)]).toEqual(["text of U/c", [], null]);
  panes = null; calls.length = 0; const w = await tabs("U/b"); await ui(w, { close: "U/b" }); expect(calls).toEqual([]); // alone in its tab
});
test("a save that fails or meets a change keeps the tab open", async () => {
  disk.set("V/a", "1"); const v = await tabs("V/a", "V/b"); type(v, "mine"); disk.set("V/a", "agent"); await ui(v, { close: "V/a" }); v.save(cx); await settle(); await ui(v);
  expect(state(v)).toEqual(["V/a", "mine", true, ["V/a", "V/b"]]); v.save(cx, { over: true }); await settle(); await ui(v); expect(disk.get("V/a")).toBe("mine"); expect(state(v)[0]).toBe("V/b");
});
test("a click or a close during a save waits for it", async () => {
  for (const more of [{ path: "W/b" }, { close: "W/a" }]) {
    disk.set("W/a", "1"); const v = await tabs("W/a", "W/b"); type(v, "x"); const go = slow("W/a"); v.save(cx); ask(at, more); v.render(cx); expect(v.path).toBe("W/a");
    v.open({ path: "W/b", at: 9 }, cx); expect(v.path).toBe("W/a"); go(); await settle(); await ui(v); expect([disk.get("W/a"), v.path, drafts()]).toEqual(["x", "W/b", []]);
  }
});
test("a file closed while it loads doesn't come back", async () => {
  const v = await tabs("X/a", "X/b"); disk.set("X/c", "late"); const go = slow("X/c"); ask(at, { files: ["X/a", "X/b", "X/c"], path: "X/c" }); v.render(cx); await new Promise(r => setTimeout(r));
  v.shut("X/c", cx); go(); await settle(); await ui(v); expect(state(v)).toEqual(["X/b", "text of X/b", false, ["X/a", "X/b"]]);
});
test("clicked files become tabs, once each; a viewer that was closed starts anew", async () => {
  live = ["t8"]; bag["viewer.open"] = {}; for (const f of ["C:/y/a.js", "C:/y/b.js", "C:/z/a.js", "c:/Y/A.js"]) disk.set(f, "x"); const click = path => handleLink({ link: { kind: "file", path }, source: { tab: "t8" } });
  for (const f of ["C:/y/a.js", "C:/y/b.js", "C:/z/a.js", "c:/Y/A.js"]) await click(f);
  expect(opened("t8")).toMatchObject({ files: ["C:/y/a.js", "C:/y/b.js", "C:/z/a.js"], path: "C:/y/a.js" }); expect(labels(opened("t8").files).map(l => l.folder)).toEqual(["y", "", "z"]);
  panes = []; await new Promise(r => setTimeout(r)); await click("C:/y/b.js"); expect(opened("t8").files).toEqual(["C:/y/b.js"]); panes = null;
  bag["viewer.open"] = { t8: { path: "old", at: 1 } }; expect(opened("t8").files).toEqual(["old"]);
  live = ["t1", "t2"];
});
test("pictures come back at once, and are copied again only if they changed", async () => {
  const pic = path => { disk.set(path, new Error("not UTF-8")); return path; }, v = await tabs(pic("D:/P/a.png"), pic("D:/P/b.png")), { asset } = v; expect(asset).toBeTruthy(); await ui(v, { path: "D:/P/b.png" }); expect(v.asset).not.toBe(asset);
  copies = []; await ui(v, { path: "D:/P/a.png" }); expect(copies[0][1]).toContain("/L"); expect(v.asset).not.toBe(asset); // the mock says: changed
  same0 = true; const kept = v.asset; await ui(v, { path: "D:/P/b.png" }); await ui(v, { path: "D:/P/a.png" }); expect(v.asset).toBe(kept); same0 = false;
});
test("a page that fails while another file is shown changes only itself", async () => {
  const v = await tabs("Y/a.md", "Y/b.md"), page = v.page; await ui(v, { path: "Y/b.md" }); v.unformat("slow", cx, page); expect([v.reading, v.unformatted]).toEqual([true, null]);
  await ui(v, { path: "Y/a.md" }); expect([v.reading, v.unformatted]).toEqual([false, "slow"]);
});
test("tabs out of sight are counted on their side", () => {
  const w = [100, 100, 100, 100]; expect(hidden(w, 0, 400)).toEqual({ left: [], right: [] }); expect(hidden(w, 0, 250)).toEqual({ left: [], right: [2, 3] });
  expect(hidden(w, 150, 250)).toEqual({ left: [1, 0], right: [] }); expect(hidden(w, 0, 0)).toEqual({ left: [], right: [] }); expect(hidden(w, 0, 360, 400)).toEqual({ left: [], right: [] });
});
test("closing while a draft still loads asks too, and saving closes only the file it was asked for", async () => {
  const v = await tabs("Q/a", "Q/b"); type(v, "mine"); v.keepDraft(); await ui(v, { path: "Q/b" }); v.views = []; type(v, "b2"); const go = slow("Q/a"); ask(at, { path: "Q/a" }); v.render(cx); await new Promise(r => setTimeout(r));
  v.shut("Q/a", cx); go(); await settle(); await ui(v); expect(state(v)).toEqual(["Q/a", "mine", true, ["Q/a", "Q/b"]]); expect(v.closing).toBe("Q/a");
  v.closing = "Q/b"; v.save(cx); await settle(); expect(opened(at).files).toEqual(["Q/a", "Q/b"]);
});
test("the tabs are drawn once: in the top row if the layout has one", async () => {
  const v = await tabs("Z/a", "Z/b"), count = () => { const ids = el => { const n = el?.node; return n ? [...(n.set.id ?? []), ...n.kids.flatMap(ids)] : []; }; return ids(v.render(cx)).filter(id => /^file-tab-/.test(id)).length; };
  expect(count()).toBe(2); top = { children: [{ content: { mod: "top-tabs" } }] }; expect(count()).toBe(0);
  v.place(500); expect(bag["viewer.box"].t1).toEqual({ width: 500, x: null }); v.place(500, 900); v.place(400); expect(bag["viewer.box"].t1).toEqual({ width: 400, x: 1000 }); top = null;
});
test("a draft of one file outlives a visit to another", async () => {
  disk.set("c", "old"); disk.set("d", "other");
  const v = await make("c"); type(v, "draft"); v.keepDraft();
  const w = await make("d"); type(w, "new"); w.keepDraft();
  expect((await make("c")).code.value()).toBe("draft");
});
test("text it can't keep exactly is read-only", async () => {
  disk.set("e", "a\uFFFDb");
  const v = await make("e"); type(v, "zz"); v.save(cx); await settle();
  expect(disk.get("e")).toBe("a\uFFFDb");
});
test("links", async () => {
  panes = []; calls.length = 0; bag["viewer.open"] = {};
  const click = (path, more = {}, raw = path) => handleLink({ link: { kind: "file", path, raw, line: 3 }, source: { tab: "t1", pane: "p1", machine: null, ...more } });
  disk.set("x.png", new Error("not UTF-8")); disk.set("C:/p/x.png", new Error("not UTF-8")); disk.set("C:/p/-LOG:v.png", ""); disk.set("bin", "a\0"); disk.set("big.mp4", new Error("over 1 MiB")); disk.set("ok.js", "x");
  for (const p of ["missing", "C:/gone.png", "C:/p/-LOG:v.png", "x.png", "bin", "gone.mp4", "big.mp4", "a.html", "a.pdf"]) expect(await click(p)).toBe("pass");
  expect(await click("ok.js", { machine: "srv" })).toBe("pass");
  expect(calls.length).toBe(0);
  copies = []; disk.set("D:/a b/v.mp4", new Error("over 1 MiB"));
  expect(await click("D:/a b/v.mp4")).toBe("handled"); expect(copies).toEqual([["explorer.exe", ["D:\\a b\\v.mp4"]]]);
  panes = [{ pane: "p1", terminal: "t", tab: "t1", scroll: { offset: 0, len: 1 } }]; disk.set("D:/p/y.js", "y");
  expect(await click("C:\\p\\y.js", {}, "/p/y.js:7")).toBe("handled"); expect(bag["viewer.open"].t1.path).toBe("D:/p/y.js"); panes = [];
  expect(await click("ok.js")).toBe("handled");
  expect(bag["viewer.open"].t1.line).toBe(3); expect(calls.at(-1)[0]).toBe("pane.split");
  panes = [{ mod: "viewer", tab: "t1", pane: "p9" }];
  await click("C:/p/x.png"); expect(calls.at(-1)).toEqual(["pane.focus", { pane: "p9" }]);
  panes = null;
});
test("closing an untouched copy leaves another tab's draft alone", async () => {
  disk.set("f", "old");
  const v = await make("f"); at = "t2"; const clean = await make("f");
  at = "t1"; type(v, "draft"); v.keepDraft(); at = "t2"; clean.keepDraft(); at = "t1";
  expect(drafts()).toContain("f");
});
const slow = path => { let go; hold = { path, wait: new Promise(r => { go = r; }) }; return () => { hold = null; go(); }; };
test("tabs keep their own drafts of one file, and a closed tab's is found again", async () => {
  bag["viewer.drafts"] = {}; disk.set("g", "old");
  const one = await make("g"); at = "t2"; const two = await make("g");
  at = "t1"; type(one, "ONE"); one.keepDraft(); at = "t2"; type(two, "TWO"); two.keepDraft();
  expect(Object.keys(bag["viewer.drafts"].g)).toEqual(["t1", "t2"]);
  at = "t3"; live = ["t2", "t3"];
  expect((await make("g")).code.value()).toBe("ONE");
  expect(Object.keys(bag["viewer.drafts"].g).sort()).toEqual(["t2", "t3"]);
  at = "t1"; live = ["t1", "t2"]; bag["viewer.drafts"] = {};
});
test("a draft of a deleted file is still there and can be saved", async () => {
  disk.set("h", "old"); const v = await make("h"); type(v, "draft"); v.keepDraft(); disk.delete("h");
  const w = await make("h"); expect(w.code.value()).toBe("draft");
  w.save(cx); await settle(); expect(w.conflict).toBe("gone");
  w.save(cx, { over: true }); await settle(); expect(disk.get("h")).toBe("draft"); expect(drafts()).toEqual([]);
});
test("only the last file asked for is shown", async () => {
  disk.set("k", "slow"); disk.set("l", "fast");
  const v = new Viewer(); v.init({}, cx); const go = slow("k");
  v.open({ path: "k", at: 1 }, cx); v.open({ path: "l", at: 2 }, cx); go(); await settle();
  expect([v.path, v.code.value()]).toEqual(["l", "fast"]);
});
test("picture names never become robocopy options or patterns", async () => {
  const { copyPicture } = await import("./picture.js"); copies = [];
  for (const p of ["C:/p/-LOG:v.png", "C:/p/-shot.png", "C:/p/*.png", "p/x.png", "C:/p/a\".png"]) await expect(copyPicture(p, "t1")).rejects.toThrow();
  expect(copies.length).toBe(0);
  await copyPicture("D:/x.png", "t1"); expect(copies[0][1][0]).toBe("D:\\.");
});
test("only on Windows", async () => {
  disk.set("/p/w.js", "x"); const click = () => handleLink({ link: { kind: "file", raw: "/p/w.js", path: "/p/w.js" }, source: { tab: "t1", pane: "p1" } });
  platform = "macos"; expect(await click()).toBe("pass"); platform = "windows"; expect(await click()).toBe("handled");
});
test("a picture that could name another server is never drawn", async () => {
  const { copyPicture } = await import("./picture.js"), was = bytes;
  bytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><image href="//h/s/a.png"/></svg>');
  await expect(copyPicture("D:/x.png", "t1")).rejects.toThrow("safely"); bytes = was;
});
test("each tab finds its own draft, however the path is spelled", async () => {
  disk.set("D:/S.md", "old"); disk.set("d:/s.md", "old");
  bag["viewer.drafts"] = { "D:/S.md": { t1: { disk: "old", text: "first" } }, "d:/s.md": { t2: { disk: "old", text: "second" } } };
  at = "t2"; expect((await make("D:/S.md")).code.value()).toBe("second");
  at = "t1"; expect((await make("d:/s.md")).code.value()).toBe("first"); bag["viewer.drafts"] = {};
});
test("a page that can't be formatted opens as plain text and can be edited", async () => {
  disk.set("deep.md", "> ".repeat(60) + "x"); const v = await make("deep.md"); v.handle.is_focused = () => false; type(v, "> ".repeat(60) + "y"); v.reading = true;
  v.page.show(v.now, cx); await settle();
  expect([v.reading, v.unformatted, v.code.value().at(-1), v.dirty]).toEqual([false, "nested too deep", "y", true]);
  v.save(cx); await settle(); expect(disk.get("deep.md").at(-1)).toBe("y");
});
test("formatting that fails late leaves the editor in use alone", async () => {
  disk.set("late.md", "> ".repeat(60) + "x"); const v = await make("late.md"), { code } = v; v.handle.is_focused = () => false;
  v.page.show(v.now, cx); v.reading = false; type(v, "typed"); await settle();
  expect([v.code === code, v.now, v.unformatted]).toEqual([true, "typed", null]);
  v.reading = true; v.unformat("x", cx); expect([v.code === code, v.reading]).toEqual([true, false]);
  const go = slow("late.md"); v.save(cx); v.reading = true; v.unformat("x", cx); go(); await settle(); expect(disk.get("late.md")).toBe("typed");
});
test("a file that can't be read still shows its draft", async () => {
  disk.set("q", "old"); const v = await make("q"); type(v, "draft"); v.keepDraft(); disk.set("q", new Error("over 1 MiB"));
  const w = await make("q"); expect(w.code.value()).toBe("draft"); expect(w.problem).toContain("over 1 MiB"); bag["viewer.drafts"] = {};
});
test("a closed pane's draft is found from another tab, and reloading keeps it stored", async () => {
  disk.set("r", "old"); const v = await make("r"); type(v, "draft"); v.keepDraft();
  live = ["t2"]; at = "t2"; const w = await make("r"); expect(w.code.value()).toBe("draft");
  bag["viewer.drafts"] = { r: { gone: { disk: "old", text: "orphan" } } }; w.reload(cx); await settle();
  expect(w.code.value()).toBe("old"); expect(bag["viewer.drafts"].r.gone.text).toBe("orphan");
  at = "t1"; live = ["t1", "t2"]; bag["viewer.drafts"] = {};
});
test("no conflict when the disk already holds this text", async () => {
  disk.set("s", "old"); const v = await make("s"); type(v, "new"); disk.set("s", "new"); v.save(cx); await settle();
  expect(v.conflict).toBe(null); expect(v.dirty).toBe(false);
});
test("Markdown opens formatted, a link with a line in the editor", async () => {
  disk.set("t.md", "# T"); disk.set("t.js", "x");
  const v = await make("t.md"); expect(v.reading).toBe(true);
  v.open({ path: "t.md", line: 1, at: 2 }, cx); expect(v.reading).toBe(false);
  expect((await make("t.js")).reading).toBe(false);
});
test("links in Markdown open files here, pages in the browser, programs never", async () => {
  disk.set("C:/d/a.md", "# A"); disk.set("C:/b.md", "# B"); disk.set("C:/d/x.exe", new Error("not UTF-8"));
  const v = await make("C:/d/a.md"); copies = [];
  v.follows("../b.md#top", cx); await settle(); expect(bag["viewer.open"].t1.path).toBe("C:/b.md");
  for (const url of ["x.exe", "#top", "javascript:x", "mailto:a@b.c", "file://srv/x.exe"]) v.follows(url, cx);
  await settle(); expect(copies).toEqual([]); expect(bag["viewer.open"].t1.path).toBe("C:/b.md");
  v.follows("https://a.b/c", cx); expect(web).toEqual(["https://a.b/c"]);
});
test("a click that may mean two files, or that Herdr takes for another drive, opens neither", async () => {
  bag["viewer.open"] = {}; notes.length = copies.length = 0; panes = [{ pane: "p1", terminal: "t", tab: "t1", scroll: { offset: 0, len: 1 } }];
  const click = (raw, path) => handleLink({ link: { kind: "file", raw, path }, source: { tab: "t1", pane: "p1" } });
  disk.set("C:/p/r.md", "c"); disk.set("D:/p/r.md", "d"); screen = "cp C:/p/r.md D:/p/r.md";
  expect(await click("/p/r.md", "C:\\p\\r.md")).toBe("handled"); expect(notes).toEqual(["Which file?"]); expect(bag["viewer.open"]).toEqual({});
  screen = "D:/p/x.xlsx"; expect(await click("/p/x.xlsx", "C:/p/x.xlsx")).toBe("handled"); expect(notes.length).toBe(2);
  expect(await click("/p/x.xlsx", "D:\\p\\x.xlsx")).toBe("pass");
  disk.set("D:/a,b/v.mp4", ""); screen = "D:/a,b/v.mp4"; expect(await click("/a,b/v.mp4", null)).toBe("handled"); expect(copies).toEqual([]);
  panes = null;
});
test("two quick clicks open one viewer", async () => {
  panes = []; calls.length = 0; disk.set("z.js", "z");
  const click = () => handleLink({ link: { kind: "file", path: "z.js" }, source: { tab: "t2" } });
  await Promise.all([click(), click()]); expect(calls.filter(c => c[0] === "pane.split").length).toBe(1); panes = null;
});
test("reloading keeps the edits when the new text can't be read, and the mode", async () => {
  disk.set("u.md", "old"); const v = await make("u.md"); v.reading = false; type(v, "mine"); v.keepDraft();
  disk.set("u.md", new Error("locked")); v.reload(cx); await settle();
  expect(v.code.value()).toBe("mine"); expect(v.problem).toContain("locked"); expect(drafts()).toContain("u.md");
  disk.set("u.md", "new"); v.reload(cx); await settle();
  expect([v.code.value(), v.dirty, v.reading, v.problem]).toEqual(["new", false, false, null]); expect(drafts()).not.toContain("u.md");
});
test("text over 1 MiB is not saved, and lines in Markdown links count", async () => {
  disk.set("w", "1"); const v = await make("w"); type(v, "a".repeat(1048577)); v.save(cx); await settle();
  expect(disk.get("w")).toBe("1"); expect(v.problem).toContain("1 MiB"); expect(v.dirty).toBe(true); bag["viewer.drafts"] = {};
  disk.set("C:/d/a.md", "# A"); disk.set("C:/d/s.js", "x"); const m = await make("C:/d/a.md");
  for (const url of ["s.js#L12", "s.js:12"]) { bag["viewer.open"] = {}; m.follows(url, cx); await settle(); expect(bag["viewer.open"].t1).toMatchObject({ path: "C:/d/s.js", line: 12 }); }
});
test("reload: typing meanwhile is kept, no draft stays behind", async () => {
  disk.set("aa", "old"); disk.set("bb", "b"); const v = await make("aa"); type(v, "mine"); v.keepDraft(); disk.set("aa", "a\uFFFDb");
  const go = slow("aa"); v.reload(cx); type(v, "mine+"); go(); await settle(); expect(v.code.value()).toBe("mine+");
  v.reload(cx); await settle();
  expect([v.locked, v.code.value()]).toEqual([true, "a\uFFFDb"]); expect(drafts()).not.toContain("aa");
});
test("the newest click wins, and letter case makes no other file", async () => {
  for (const p of ["ca", "cb", "cc"]) disk.set(p, p);
  const v = await make("ca"); type(v, "x"); v.open({ path: "CA", at: 2 }, cx); expect([v.path, v.code.value()]).toEqual(["ca", "x"]);
  v.open({ path: "cb", at: 3 }, cx); v.open({ path: "cc", at: 4 }, cx); await settle();
  expect(v.path).toBe("cc");
});
test("in a full-screen program the drive is read too", async () => {
  bag["viewer.open"] = {}; panes = [{ pane: "p1", terminal: "t", tab: "t1", scroll: null }]; screen = "D:/p/r.md";
  await handleLink({ link: { kind: "file", raw: "/p/r.md", path: "C:/p/r.md" }, source: { tab: "t1", pane: "p1" } });
  expect(bag["viewer.open"].t1.path).toBe("D:/p/r.md"); panes = null;
});
test("a draft is found whatever the case of its path", async () => {
  bag["viewer.drafts"] = {}; disk.set("D:/a/x.md", "old"); const v = await make("D:/a/x.md"); type(v, "draft"); v.keepDraft();
  expect((await make("d:/A/X.md")).code.value()).toBe("draft"); bag["viewer.drafts"] = {};
});
test("an address from the top is looked up in the repository", async () => {
  const { findFile } = await import("./picture.js"); disk.set("D:/r/.git", new Error("a folder"));
  expect(await findFile("/docs/x.png", "D:/r/a/b/c.md")).toBe("D:/r/docs/x.png"); expect(await findFile("/x.png", "D:/none/c.md")).toBe(null);
  expect(await findFile("//evil/s/x.png", "D:/r/c.md")).toBe(null);
});
test("pictures: none dropped while others load, none fetched for a closed page, the web only on a click", async () => {
  const { Page } = await import("./page.js"); const was = made; made = []; let wait = [];
  copyGate = () => new Promise(r => wait.push(r)); const flush = async () => { for (let i = 0; i < 40; i++) { const w = wait; wait = []; w.forEach(r => r()); await new Promise(r => setTimeout(r)); } };
  const page = new Page("D:/p/a.md", { button() {}, follows() {} });
  page.blocks = [{ type: "images", images: [..."abcdefgh"].map(n => ({ src: n + ".png" })).concat({ src: "http://h/[1-9].png" }) }]; page.fetch(cx); await new Promise(r => setTimeout(r));
  expect(page.waiting).toBe(1); page.loadWeb(cx); expect(page.waiting).toBe(0); page.fetch(cx); await new Promise(r => setTimeout(r)); await flush(); expect(dropped).toBe(0); const curl = copies.find(c => c[0] === "curl.exe")[1]; expect(curl.slice(0, 2)).toEqual(["-q", "-g"]);
  const gone = new Page("D:/p/b.md", { button() {}, follows() {} }); copies = []; gone.blocks = [{ type: "images", images: Array.from({ length: 60 }, (_, i) => ({ src: `n${i}.png` })) }];
  gone.fetch(cx); await new Promise(r => setTimeout(r)); gone.close(); await flush(); expect(copies.length).toBe(6); copyGate = null; made = was;
});
test("only written text reaches Herdr's parsers, and its links find their way back", () => {
  const went = [], page = new Page("D:/p/a.md", { button: () => drawn("div"), follows: url => went.push(url), fails() {} });
  Object.assign(page, blocks("# T\n\n[a](http://u) ![p](<x.png>)\n\n***\n\n| a | n |\n|--|--:|\n| [l](v.md) | 2 |\n\n<details open><summary>s <img src=q></summary>\n\nin\n\n</details>\n\n- [x] t\n\nn[^1]\n\n[^1]: note"));
  const all = texts(page.render({})), html = all.filter(n => n.kind === "html"), table = all.filter(n => n.kind === "markdown");
  expect(html.length).toBe(7); for (const n of html) expect([n.text, /^<(?:div|h1)>/.test(n.text), /<img|\]\(/.test(n.text)]).toEqual([n.text, true, false]);
  expect(table.map(n => [n.set.raw_html, n.text.includes("](#l:")])).toEqual([[[false], true]]);
  for (const n of all.filter(n => n.set.on_link_click)) for (const [, url] of n.text.matchAll(/(#l:\d+)/g)) n.set.on_link_click[0](url, cx);
  expect(went).toEqual(["http://u", "v.md"]); page.link("#l:99", cx); expect(went.at(-1)).toBe("");
  expect(page.block({ type: "rule" }, "k", {}).node.set.h).toEqual([1]);
});
