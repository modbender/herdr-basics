import { expect, test } from "bun:test";
import { addFolder, anchor, arrange, moveFolder, moveTo, prune, renameFolder, unanchor } from "./groups.js";

test("groups", () => {
  let f = addFolder([], "Games", "a", "1");
  f = addFolder(f, "Web", null, "2");
  expect(f).toEqual([{ id: "1", name: "Games", spaces: ["a"] }, { id: "2", name: "Web", spaces: [] }]);
  f = moveTo(f, "a", "2");
  expect(f.map(x => x.spaces)).toEqual([[], ["a"]]);
  expect(moveTo(f, "a", null).map(x => x.spaces)).toEqual([[], []]);
  expect(renameFolder(f, "2", "Sites")[1].name).toBe("Sites");
  expect(prune(f, new Set(["a"]))).toBe(f);
  expect(prune(f, new Set())[1].spaces).toEqual([]);
});

const rows = (...ids) => ids.map(id => ({ id: id.replace("+", ""), tree: id.startsWith("+") }));
const shown = (folders, loose) => arrange(folders, loose).map(u => u.row === undefined ? folders[u.folder].name : loose[u.row].id).join(" ");

test("folders stand where they were dropped", () => {
  const loose = rows("a", "b", "+b2", "c");
  let f = addFolder(addFolder([], "F", "x", "f"), "G", null, "g");
  expect(shown(f, loose)).toBe("F G a b b2 c");
  const drop = (id, target) => { const m = moveFolder(f, id, target, loose); f = m.folders; return [shown(f, loose), m.below]; };
  expect(drop("f", "a")).toEqual(["G a F b b2 c", true]);
  expect(drop("f", "b")).toEqual(["G a b b2 F c", true]); // past its worktree too
  expect(drop("g", "c")).toEqual(["a b b2 F c G", true]);
  expect(drop("g", "x")).toEqual(["a b b2 G F c", false]); // on a workspace in F
  expect(drop("g", "f")).toEqual(["a b b2 F G c", true]);
  expect(drop("f", "b2")).toEqual(["a F b b2 G c", false]);
  expect(drop("g", "a")).toEqual(["G a F b b2 c", false]);
  expect(moveFolder(f, "f", "x", loose)).toBe(null);
  expect(moveFolder(f, "f", "gone", loose)).toBe(null);
  expect(moveFolder(f, "a", "b", loose)).toBe(null);
});

test("a folder keeps its place when workspaces move, go or come", () => {
  let f = moveFolder(addFolder([], "F", "x", "f"), "f", "b", rows("a", "b", "c")).folders;
  expect(shown(f, rows("a", "b", "c", "new"))).toBe("a b F c new");
  expect(shown(moveTo(f, "a", null, "c"), rows("b", "c", "a"))).toBe("b F c a");
  expect(shown(moveTo(f, "c", null, "b"), rows("a", "c", "b"))).toBe("a c b F");
  expect(shown(moveTo(f, "b", "f"), rows("a", "c"))).toBe("a F c");
  expect(shown(prune(f, new Set(["a", "c", "x"])), rows("a", "c"))).toBe("a F c");
  expect(prune(f, new Set(["a", "b", "c", "x"]))).toBe(f);
});
// "F(x) a b": the list as drawn, folders with what they hold.
const drawn = (folders, loose) => arrange(folders, loose).map(u => u.row === undefined ? `${folders[u.folder].id}(${folders[u.folder].spaces.join(" ")})` : loose[u.row].id).join(" ");
const listed = (...ids) => ids.map(id => ({ id, tree: id.endsWith("+") }));
const folder = (id, spaces, above) => ({ id, name: id, spaces, ...(above && { above }) });
test("two folders keep their order when the row between them goes", () => {
  const { folders } = moveFolder([folder("F", ["x"]), folder("G", ["y"])], "G", "a", listed("a", "b"));
  expect(drawn(folders, listed("a", "b"))).toBe("F(x) a G(y) b");
  expect(drawn(moveTo(folders, "a", "F"), listed("b"))).toBe("F(x a) G(y) b");
});
test("a workspace that was put away comes back without its folder", () => {
  expect(drawn(unanchor([folder("F", ["x"], ["a"])], ["a"]), listed("c", "a"))).toBe("F(x) c a");
});
test("a folder stands below checkouts, not below their worktrees", () => {
  const f = [folder("F", ["x"], ["a", "a+"])];
  expect(drawn(f, listed("a", "a+", "c"))).toBe("a a+ F(x) c");
  expect(drawn(moveTo(f, "a", null, "c"), listed("c", "a", "a+"))).toBe("F(x) c a a+");
  expect(drawn(moveTo([folder("F", ["x"], ["a", "a+"])], "c+", null, "a"), listed("a", "a+", "c", "c+"))).toBe("a a+ F(x) c c+");
});
test("a folder knows the rows that came above it later", () => {
  let f = [folder("G", ["g"], ["a"]), folder("F", ["f"], ["a", "b"])];
  f = moveTo(f, "g", null);
  const before = listed("a", "g", "b", "c");
  expect(drawn(f, before)).toBe("a G() g b F(f) c");
  expect(drawn(moveTo(anchor(f, before), "b", null, "c"), listed("a", "g", "c", "b"))).toBe("a G() g F(f) c b");
  expect(anchor(f, [])[1].above).toEqual(["a", "b"]);
});
test("a folder says at which row it lands, worktrees included", () => {
  const list = listed("a", "b", "b+1", "c").map(r => ({ ...r, tree: r.id === "b+1" }));
  expect(moveFolder([folder("F", [])], "F", "b", list)).toMatchObject({ below: true, at: "b+1" });
  expect(moveFolder([folder("F", [], ["a", "b", "c"])], "F", "b+1", list)).toMatchObject({ below: false, at: "b" });
});
test("worktrees that left with their checkout don't take the folder along", () => {
  const git = ["a", "c", "d"].flatMap(id => id === "a" ? [] : [{ id, tree: false }]).concat({ id: "a", tree: false }, { id: "aw", tree: true });
  const f = anchor([folder("F", ["x"], ["aw"])], git), plain = git.map(r => ({ ...r, tree: false }));
  expect(f[0].above).toEqual([]); expect(drawn(f, plain)).toBe("F(x) c d a aw"); expect(anchor(f, git)).toBe(f);
  expect(drawn(unanchor([folder("F", ["x"], ["a", "aw"])], ["a", "aw"]), listed("c", "d", "aw"))).toBe("F(x) c d aw");
});
test("a worktree that went into a folder with its checkout is forgotten", () => {
  const f = [folder("F", ["x", "a"], ["aw"]), folder("N", [])], loose = listed("b");
  expect(anchor(f, loose, ["x", "a", "aw"])[0].above).toEqual([]);
  expect(drawn(anchor(f, loose, ["x", "a", "aw"]), listed("b", "aw"))).toBe("F(x a) N() b aw");
});
test("a new folder above keeps its order when the row between goes", () => {
  const f = [folder("F", ["x"], ["a"]), folder("N", [])];
  expect(drawn(f, listed("a", "b"))).toBe("N() a F(x) b");
  expect(drawn(prune(anchor(f, listed("a", "b")), new Set(["b", "x"])), listed("b"))).toBe("N() F(x) b");
});
test("nothing to add: the same folders, so nothing is written", () => {
  const f = [folder("G", ["g"]), folder("F", ["f"], ["a", "gone"])];
  expect(anchor(f, listed("a", "b"))).toBe(f); expect(anchor(f, [])).toBe(f);
  const g = anchor([folder("F", [], ["b"])], listed("a", "b", "c")); expect(anchor(g, listed("a", "b", "c"))).toBe(g);
});
