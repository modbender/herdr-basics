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

// Settings with which git would start a program, or fetch over one, while it compares files.
export const PROGRAMS = ["config", "--show-scope", "--name-only", "--includes", "--get-regexp", "^(filter\\..*\\.(clean|process)|extensions\\.partialclone|remote\\..*\\.promisor)$"];
// Is there none from the folder itself? It may be a stranger's. LFS is fine: its files aren't compared.
export const harmless = r => r?.code === 1 || (r?.code === 0 && r.stdout.trim().split(/\r?\n/).every(line => /^(?:system|global)\t|^\w+\tfilter\.lfs\.(?:clean|process)$/.test(line)));

// `wsl.exe -l -q` prints UTF-16, read here as text with NULs. The default distro comes first.
export function distros(stdout) {
  return stdout.replace(/[\0\uFEFF]/g, "").split(/\r?\n/).map(s => s.trim()).filter(s => s && !/^docker-desktop/i.test(s));
}

export const withRecent = (list, folder) =>
  [folder, ...(Array.isArray(list) ? list : []).filter(f => f.toLowerCase() !== folder.toLowerCase())].slice(0, 6);
