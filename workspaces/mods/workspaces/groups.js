// The sidebar's own folders: [{ id, name, spaces: [space ids], above: [space ids] }]. Nothing on disk
// (folders.js is about those). A space is in one folder at most. Tested by groups.test.js.
export const FOLDERS = "workspaces.folders";

// Outside folders (`id` null) it lands beside `beside`, on the same side of every folder.
export const moveTo = (folders, space, id, beside) => folders.map(f => {
  const spaces = f.spaces.filter(s => s !== space);
  const next = { ...f, spaces: f.id === id ? [...spaces, space] : spaces };
  if (f.above) next.above = [...f.above.filter(s => s !== space), ...(f.above.includes(beside) ? [space] : [])];
  return next;
});

// A folder stands below the last of its `above` that is still listed, without one at the top.
// `loose`: the workspaces outside folders in their order, [{ id, tree }]; a `tree` one stays with the one before it.
function slot(folder, loose) {
  let at = 0;
  loose.forEach((r, i) => { if (!r.tree && folder.above?.includes(r.id)) at = i + 1; });
  while (at && loose[at]?.tree) at++;
  return at;
}

// Folders and loose workspaces as the list shows them: [{ folder: index } or { row: index }].
export function arrange(folders, loose) {
  const at = folders.map(f => slot(f, loose)), out = [];
  for (let i = 0; i <= loose.length; i++) {
    at.forEach((n, k) => { if (n === i) out.push({ folder: k }); });
    if (i < loose.length) out.push({ row: i });
  }
  return out;
}

// With every row that stands above a folder now, also those that came there later: should the ones it knows go,
// it stays below the others. Without the worktrees that went below it with their checkout: seen as plain rows
// (before git is known) they would take it along. In the order drawn. The same array when nothing changes.
// `elsewhere`: workspaces in folders or settled.
export function anchor(folders, loose, elsewhere = []) {
  const next = drawn(folders.map(f => {
    if (!f.above) return f;
    const at = slot(f, loose), stale = new Set([...loose.slice(at).filter(r => r.tree).map(r => r.id), ...elsewhere]);
    const more = loose.slice(0, at).map(r => r.id).filter(id => !f.above.includes(id));
    return more.length || f.above.some(id => stale.has(id)) ? { ...f, above: [...f.above.filter(id => !stale.has(id)), ...more] } : f;
  }), loose);
  return next.every((f, i) => f === folders[i]) ? folders : next;
}

// Workspaces put away or brought back: they stand at the end then, and no folder should follow them there.
export const unanchor = (folders, gone) => folders.map(f => f.above ? { ...f, above: f.above.filter(s => !gone.includes(s)) } : f);

// Folder `id` dropped on another folder or a workspace (`target`): { folders, below, at }, `below` when it
// lands below the row `at`, else above it. null: nothing to move.
export function moveFolder(folders, id, target, loose) {
  const own = folders.find(f => f.id === id), rest = folders.filter(f => f !== own);
  const into = folders.find(f => f.id === target || f.spaces.includes(target));
  if (!own || into === own) return null;
  if (into) {
    const shown = arrange(folders, loose).map(u => folders[u.folder]), below = shown.indexOf(own) < shown.indexOf(into);
    rest.splice(rest.indexOf(into) + (below ? 1 : 0), 0, { ...own, above: into.above });
    return { folders: drawn(rest, loose), below, at: target };
  }
  let at = loose.findIndex(r => r.id === target);
  if (at < 0) return null;
  while (at && loose[at].tree) at--;
  const below = slot(own, loose) <= at;
  if (below) do at++; while (loose[at]?.tree);
  const moved = { ...own, above: loose.slice(0, at).map(r => r.id) };
  return { folders: drawn(below ? [moved, ...rest] : [...rest, moved], loose), below, at: loose[below ? at - 1 : at].id };
}

// In the order on screen: two folders that come to stand at one place keep it.
const drawn = (folders, loose) => arrange(folders, loose).filter(u => u.row === undefined).map(u => folders[u.folder]);

export function addFolder(folders, name, space, id = `f${Date.now().toString(36)}`) {
  const next = [...folders, { id, name, spaces: [] }];
  return space ? moveTo(next, space, id) : next;
}

export const renameFolder = (folders, id, name) => folders.map(f => f.id === id ? { ...f, name } : f);

// Without the spaces that are gone; the same array when there are none.
export const prune = (folders, live) => folders.every(f => [...f.spaces, ...f.above ?? []].every(s => live.has(s))) ? folders
  : folders.map(f => ({ ...f, spaces: f.spaces.filter(s => live.has(s)), ...(f.above && { above: f.above.filter(s => live.has(s)) }) }));
