// Pure path helpers for the + menu (tested by folders.test.js).

// \\wsl.localhost\Ubuntu\home\me or \\wsl$\Ubuntu\home\me -> { distro, path }, else null.
export function wslPath(folder) {
  const m = /^[\\/]{2}(?:wsl\.localhost|wsl\$)[\\/]([^\\/]+)(.*)$/i.exec(folder);
  return m && { distro: m[1], path: m[2].replace(/\\/g, "/").replace(/\/+$/, "") || "/" };
}

export function folderName(folder) {
  return folder.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || folder;
}

// What space.new needs to open a folder; a WSL folder gets a shell of its distro.
export function spaceFor(folder) {
  const wsl = wslPath(folder);
  return { name: folderName(folder), folder, machine: "",
    ...(wsl ? { argv: ["wsl.exe", "-d", wsl.distro, "--cd", wsl.path] } : {}) };
}

// A folder may be a stranger's, and its own settings can have git start programs: a filter when files are compared,
// and a fetch for what a partial clone lacks. The names of all settings, and whether none of those is the folder's own.
// Herdr cuts a program's output at 8 MiB without saying so: a list that long may hide one.
export const SETTINGS = ["config", "--show-scope", "--name-only", "--includes", "--list"];
export const harmless = r => r?.code === 0 && r.stdout.length < 1e6 && r.stdout.split(/\r?\n/).every(line =>
  /^(?:(?:system|global)\t.*|[a-z]+\tfilter\.lfs\.(?:clean|process)|)$/.test(line) || !/\t(?:filter\.[^]*\.(?:clean|process)|extensions\.partialclone|remote\.[^]*\.(?:promisor|partialclonefilter))$/i.test(line));
// LFS is left on so that its repos keep their counts, but with nothing to start: git also looks at files it doesn't compare.
export const NO_LFS = ["-c", "filter.lfs.clean=", "-c", "filter.lfs.process=", "-c", "filter.lfs.required=false"];

// `wsl.exe -l -q` prints UTF-16, read here as text with NULs. The default distro comes first.
export function distros(stdout) {
  return stdout.replace(/[\0\uFEFF]/g, "").split(/\r?\n/).map(s => s.trim()).filter(s => s && !/^docker-desktop/i.test(s));
}

export const withRecent = (list, folder) =>
  [folder, ...(Array.isArray(list) ? list : []).filter(f => f.toLowerCase() !== folder.toLowerCase())].slice(0, 6);
