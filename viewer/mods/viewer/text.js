// Pure helpers of the viewer (tested by text.test.js).
export const fileName = path => path.split(/[\\/]/).pop();
export const folderOf = path => path.slice(0, path.length - fileName(path).length).replace(/(?<!:)[\\/]$/, "");
export const extension = path => /\.([^.]+)$/.exec(fileName(path))?.[1].toLowerCase() ?? "";
export const isPicture = path => ["png", "jpg", "jpeg", "gif", "webp", "bmp", "tif", "tiff", "ico", "svg"].includes(extension(path));
export const isMarkdown = path => ["md", "markdown"].includes(extension(path));
// No Windows path holds these; handed to a program, a quote could end its argument.
const odd = path => /[\0-\x1f"<>|?*]|:/.test(path.replace(/^[a-z]:/i, ""));
// The copy is made by robocopy, which reads a leading "-" as an option.
export const canCopy = path => /^([a-z]:[\\/]|[\\/]{2})/i.test(path) && !odd(path) && !fileName(path).startsWith("-");
// Herdr draws whatever holds an SVG as one, under any name, and an SVG can name a file on another server.
// `bytes` of a picture: may it be drawn? Only what is known, and an SVG only if its pictures are inside it.
export function harmless(bytes) {
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) return false; // a packed SVG: Herdr would unpack it, this check can't
  const head = String.fromCharCode(...bytes.slice(0, 12));
  if (/^(?:\x89PNG|\xff\xd8\xff|GIF8|RIFF[\s\S]{4}WEBP|II\*\0|MM\0\*|BM|\0\0\x01\0)/.test(head)) return true;
  if (bytes.length > 1048576) return false;
  let text = "";
  for (let i = 0; i < bytes.length; i += 4096) text += String.fromCharCode(...bytes.slice(i, i + 4096));
  if (!/<svg[\s>]/.test(text) || /<!ENTITY/i.test(text)) return false;
  const pictures = text.match(/<[^\s<>/]*image(?:[^<>"']|"[^"]*"|'[^']*')*>/gi) ?? [];
  return pictures.length === (text.match(/<[^\s<>/]*image/gi) ?? []).length
    && pictures.every(tag => [...tag.matchAll(/href\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].every(m => /^\s*data:/i.test(m[1] ?? m[2])) && (tag.match(/href/gi) ?? []).length === (tag.match(/href\s*=\s*["']\s*data:/gi) ?? []).length);
}
// Shown by their own program, as Windows has it set.
export const opensOutside = path => ["mp4", "mkv", "mov", "avi", "webm", "m4v", "wmv", "mp3", "wav", "flac", "ogg", "m4a", "html", "htm", "pdf"].includes(extension(path));

// Explorer splits its command line at commas, and Herdr quotes only what holds a space.
export const explorerSplits = path => path.includes(",") && !/[ \t]/.test(path);

// Herdr's link rule knows no drive letters: of D:/a/b.png it reports /a/b.png, which Windows looks
// for on C:. `text` is what the terminal shows, where the letter still stands before the link.
// Every path the click can have meant; "" stands for one shown without a drive.
export function withDrives(raw, text) {
  if (!raw.startsWith("/")) return [];
  const name = raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const shown = text.matchAll(new RegExp(`(?:(?<![A-Za-z0-9])([A-Za-z]:)|(?<![\\w.~:\\\\-]))${name}(?![\\w-]|\\.\\w)`, "g"));
  const path = raw.replace(/\.$/, "").replace(/(?::\d+(?:[-:]\d+)?|#L\d+(?:-L?\d+)?)$/, "");
  return [...new Set([...shown].map(m => m[1] ? m[1].toUpperCase() + path : ""))];
}

// Herdr reads files up to 1 MiB (UTF-8): a bigger one could not be saved a second time.
export const tooBig = text => text.replace(/[\ud800-\udbff][\udc00-\udfff]/g, "xxxx").replace(/[\u0800-\uffff]/g, "xxx").replace(/[\u0080-\u07ff]/g, "xx").length > 1048576;

// Two spellings of one Windows path. Linux folders tell capitals apart.
const plain = path => { const p = path?.replace(/\\/g, "/"); return /^\/\/wsl/i.test(p) ? p : p?.toLowerCase(); };
export const same = (a, b) => plain(a) === plain(b);

// Markdown nested this deep, which takes a long start of a line, isn't given to the editor's colours.
export const nestsDeep = text => /^[ \t>*+\-\d.)]{160}/m.test(text);

// What the editor shows, and `back` to turn it into the file's own form again.
export function unpack(raw) {
  const bom = raw.startsWith("\uFEFF") ? "\uFEFF" : "";
  const body = raw.slice(bom.length);
  // Only a file that is CRLF throughout: a mixed one must keep each line as it is.
  const crlf = body.includes("\r\n") && !/(^|[^\r])\n|\r(?!\n)/.test(body);
  // Windows text pasted into a file without any CR must not mix its line endings.
  const plain = !body.includes("\r");
  return { text: crlf ? body.replace(/\r\n/g, "\n") : body, back: text => bom + (crlf ? text.replace(/\r?\n/g, "\r\n") : plain ? text.replace(/\r\n/g, "\n") : text) };
}

// UTF-16 offset of a 1-based line and column, kept inside the text.
export function offsetOf(text, line, column = 1) {
  let start = 0;
  for (let n = 1; n < line; n++) {
    const next = text.indexOf("\n", start);
    if (next < 0) break;
    start = next + 1;
  }
  const end = text.indexOf("\n", start);
  return Math.min(start + Math.max(0, column - 1), end < 0 ? text.length : end);
}

// Markdown to show: the settings block some files start with would turn into a big heading.
export const formatted = text => text.replace(/^---\n(?=[\w-]+:)([\s\S]*?)\n---(?=\n|$)/, "~~~~~~yaml\n$1\n~~~~~~");

// The file a Markdown link names, from the folder of the file it stands in. null: not a file.
// `root`: the folder that an address starting with "/" is meant from.
export function linkedFile(url, from, root) {
  let path = url.replace(/^file:\/\/\/(?=[a-z]:)/i, "").replace(/[?#].*$/, "");
  try { path = decodeURIComponent(path); } catch {}
  path = path.replace(/\\/g, "/");
  if (odd(path)) return null;
  if (/^[a-z]:\//i.test(path)) return path;
  const rooted = root && /^\/(?!\/)/.test(path);
  if (!path || (path.startsWith("/") && !rooted) || /^[a-z][\w+.-]*:/i.test(path)) return null;
  const parts = (rooted ? root : folderOf(from)).replace(/\\/g, "/").replace(/\/$/, "").split("/");
  const least = parts[0] ? 1 : 4; // never above the drive, or the server and share: another server would be asked
  for (const part of path.split("/")) {
    if (part === "..") { if (parts.length > least) parts.pop(); } else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}
