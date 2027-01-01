// Herdr draws only pictures inside its own folder, so the viewer shows a temporary copy.
import { mkdir, readdir, readFile, rmdir, unlink, writeFile } from "fs/promises";
import { appHome, exec, readTextFile, spaces } from "herdr";
import { canCopy, fileName, folderOf, harmless, linkedFile } from "./text.js";

const ROOT = "data/viewer";
const key = tab => String(tab ?? "none").replace(/\W/g, "_");

let count = 0;
const fresh = tab => `${ROOT}/${key(tab)}-${Date.now()}${String(count = (count + 1) % 1000).padStart(3, "0")}`;

const KINDS = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg", "image/bmp": "bmp" };

// A picture on the web. Only ever called after a click: its server sees who asks.
export async function fetchPicture(url, tab) {
  const at = fresh(tab), file = `${appHome()}/${at}/web`;
  await mkdir(`${appHome()}/${at}`, { recursive: true });
  // curl: Herdr's fetch hands out text only. -q: without the person's own curl settings; -g: [1-9] in an address is no range.
  const r = await exec("curl.exe", ["-q", "-g", "-sSfL", "--proto", "=http,https", "--proto-redir", "=http,https", "--max-time", "20", "--max-filesize", "20971520", "-w", "%{content_type}", "-o", file.replace(/\//g, "\\"),
    url.replace(/"/g, "%22").replace(/^(https:\/\/github\.com\/[^/]+\/[^/]+)\/blob\//i, "$1/raw/")], { timeout: 25000 });
  const kind = KINDS[r.stdout.split(";")[0].trim().toLowerCase()];
  if (r.code !== 0 || !kind) { await drop(`${appHome()}/${at}`); throw new Error("not a picture"); }
  const bytes = await readFile(file);
  if (!harmless(bytes)) { await drop(`${appHome()}/${at}`); throw new Error("not a picture that can be shown"); }
  await writeFile(`${file}.${kind}`, bytes);
  await unlink(file);
  return `${at}/web.${kind}`;
}

export async function copyPicture(path, tab) {
  if (!canCopy(path)) throw new Error("its name has characters that aren't supported");
  // A new folder each time: Herdr keeps a picture it has drawn under its path.
  const at = fresh(tab), name = fileName(path), folder = folderOf(path).replace(/\//g, "\\");
  // robocopy takes the names as plain arguments, makes the folder, and answers 1 for a file copied. "D:\." because a closing "\" would escape the quote.
  const r = await exec("robocopy", [folder.endsWith("\\") ? folder + "." : folder, `${appHome()}/${at}`.replace(/\//g, "\\"), name, "/A-:R", "/R:0", "/NP", "/NJH", "/NJS"], { timeout: 20000 });
  if (r.code !== 1) throw new Error("the file can't be read");
  if (!harmless(await readFile(`${appHome()}/${at}/${name}`))) { await drop(`${appHome()}/${at}`); throw new Error("it isn't a picture that can be shown safely"); }
  return `${at}/${name}`;
}

// Has the file changed since `asset` was copied from it? robocopy only looks (/L), and answers 0 for the same size and time.
export async function isNewer(path, asset) {
  const folder = folderOf(path).replace(/\//g, "\\");
  const r = await exec("robocopy", [folder.endsWith("\\") ? folder + "." : folder, `${appHome()}/${folderOf(asset)}`.replace(/\//g, "\\"), fileName(path), "/L", "/R:0", "/NP", "/NJH", "/NJS"], { timeout: 20000 });
  return r.code === 1; // 2: the file is gone
}

const drop = dir => readdir(dir).then(async files => { for (const file of files) await unlink(`${dir}/${file}`); await rmdir(dir); }).catch(() => {});

// One copy that nothing shows any more.
export const dropCopy = asset => drop(`${appHome()}/${folderOf(asset)}`);

// The file a link in `from` names; "/x" is meant from the top of its git repository, as on GitHub.
export async function findFile(url, from) {
  let root = null;
  if (url.startsWith("/")) for (let dir = folderOf(from).replace(/\\/g, "/"); dir.split("/").filter(Boolean).length > (dir.startsWith("//") ? 1 : 0); dir = dir.split("/").slice(0, -1).join("/")) {
    // null: not there. Text or an error: a worktree's file, or the folder.
    if (await readTextFile(`${dir.replace(/\/$/, "")}/.git`).catch(() => "") !== null) { root = dir; break; }
  }
  return linkedFile(url, from, root);
}

// This tab's copies, and those of tabs that are gone.
export async function dropCopies(tab) {
  const live = new Set(spaces().flatMap(s => s.tabs.map(t => key(t.id)))), own = key(tab);
  // Right after a start the tabs may not be listed yet: then only its own go.
  const ours = name => name === own || (live.has(own) && !live.has(name));
  const root = `${appHome()}/${ROOT}`;
  for (const dir of await readdir(root).catch(() => [])) {
    if (ours(dir.replace(/-\d+$/, ""))) await drop(`${root}/${dir}`);
  }
}
