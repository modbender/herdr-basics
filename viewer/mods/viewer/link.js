// Ctrl-clicked files: pictures and text open in this tab's viewer pane, sound and video in their player, the rest as usual.
import { exec, focused, notify, panes, readTextFile, run, setShared, shared, spaces, terminalRows, window } from "herdr";
import { ask, opened } from "./file-tabs.js";
import { canCopy, explorerSplits, isPicture, opensOutside, same, withDrives } from "./text.js";

// The rows on screen, where the click was.
function shown({ pane, terminal }) {
  const p = panes().find(p => p.pane === pane) ?? panes().find(p => terminal && p.terminal === terminal);
  const { rows = [] } = (p?.terminal && terminalRows(p.terminal, p.scroll?.offset ?? 0, Math.min(128, p.scroll?.len ?? 128))) || {}; // no scroll: a full-screen program
  return rows.map(r => r.cells.map(c => c.text || " ").join("") + (r.wrapped ? "" : "\n")).join("");
}

const splits = {}; // when a tab last got its viewer: panes() may not show it yet
const refuse = (title, body) => { notify({ title, body }); return "handled"; };

export async function handleLink({ link, source }) {
  if (link.kind !== "file" || source.machine) return "pass";
  if (["linux", "macos"].includes(window()?.platform)) return "pass"; // it opens files with Windows' own programs
  const meant = withDrives(link.raw ?? "", shown(source));
  setShared("viewer.click", { raw: link.raw, herdr: link.path, meant }); // the last one, to see why a click did nothing
  if (meant.length > 1) return refuse("Which file?", `${link.raw} is on screen more than once, on different drives, and Herdr doesn't say which one was clicked.`);
  const path = (meant[0] || link.path)?.replace(/\\/g, "/");
  if (!path) return "pass";
  // Herdr would open the path it took the click for, on another drive.
  const pass = () => same(path, link.path) || !meant[0] ? "pass" : refuse("Can't open this here", `${path} is missing, or not a file the viewer opens.`);
  // null: not there. An error: a folder, not UTF-8 (as most pictures), or over 1 MiB.
  const text = await readTextFile(path).catch(() => undefined);
  if (text !== null && opensOutside(path) && canCopy(path)) {
    if (explorerSplits(path)) return refuse("Can't open this from here", `${path} has a comma in it, which Explorer misreads.`);
    // Explorer reports failure even when it opened the file.
    await exec("explorer.exe", [path.replace(/\//g, "\\")]).catch(() => {});
    return "handled";
  }
  if (text === null || (isPicture(path) ? !canCopy(path) : text === undefined || text.includes("\0"))) return pass();
  const tab = source.tab ?? focused()?.tab;
  if (!tab) return pass();
  const live = new Set(spaces().flatMap(s => s.tabs.map(x => x.id)));
  setShared("viewer.open", Object.fromEntries(Object.entries(shared("viewer.open") ?? {}).filter(([id]) => live.has(id))));
  const pane = panes().find(p => p.mod === "viewer" && p.tab === tab)?.pane, coming = Date.now() - splits[tab] < 1000;
  // A viewer that was closed starts anew.
  const files = pane || coming ? opened(tab)?.files ?? [] : [], known = files.find(f => same(f, path));
  ask(tab, { files: known ? files : [...files, path], path: known ?? path, line: link.line ?? null, column: link.column ?? null });
  if (pane) run("pane.focus", { pane });
  else if (!coming) {
    splits[tab] = Date.now();
    run("pane.split", { direction: "right", ...(source.pane ? { pane: source.pane } : {}), mod: "viewer", props: { tab } });
  }
  return "handled";
}
