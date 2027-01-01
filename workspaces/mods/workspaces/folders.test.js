import { expect, test } from "bun:test";
import { distros, folderName, harmless, spaceFor, withRecent, wslPath } from "./folders.js";

test("folders", () => {
  expect(wslPath("\\\\wsl.localhost\\Ubuntu\\home\\me\\my app")).toEqual({ distro: "Ubuntu", path: "/home/me/my app" });
  expect(wslPath("\\\\wsl$\\Ubuntu\\")).toEqual({ distro: "Ubuntu", path: "/" });
  expect(wslPath("D:\\wsl$\\x")).toBeNull();
  expect(folderName("D:\\Projects\\3d\\")).toBe("3d");
  expect(spaceFor("D:\\a").argv).toBeUndefined();
  expect(spaceFor("\\\\wsl.localhost\\Ubuntu\\srv").argv).toEqual(["wsl.exe", "-d", "Ubuntu", "--cd", "/srv"]);
  expect(distros("U\0b\0u\0n\0t\0u\0\r\0\n\0d\0o\0c\0k\0e\0r\0-\0d\0e\0s\0k\0t\0o\0p\0\r\0\n\0")).toEqual(["Ubuntu"]);
  expect(withRecent(["D:\\b", "d:\\A"], "D:\\a")).toEqual(["D:\\a", "D:\\b"]);
});

test("a folder whose own settings start programs isn't compared", () => {
  const named = (...lines) => harmless({ code: 0, stdout: lines.join("\n") + "\n" });
  expect(named("system\tfilter.lfs.clean", "global\tfilter.x.clean", "global\tremote.a.promisor", "local\tcore.bare", "local\tremote.origin.url", "local\tfilter.lfs.process", "local\tfilter.x.smudge", "command\tcore.fsmonitor")).toBe(true);
  for (const line of ["local\tfilter.bad.clean", "worktree\tfilter.bad.process", "local\tfilter.LFS.clean", "local\tfilter.lfs.x.clean", "local\tfilter.a\tb\uFFFD.clean", "local\tremote.origin.promisor", "local\tremote.a.b.partialclonefilter", "local\textensions.partialclone", "other\tfilter.a.clean"])
    expect([line, named("global\tfilter.lfs.clean", line)]).toEqual([line, false]);
  expect(named("local\tx." + "y".repeat(1e6))).toBe(false); // cut off by Herdr, perhaps
  expect([harmless(null), harmless({ code: 128, stdout: "" }), harmless({ code: 1, stdout: "" })]).toEqual([false, false, false]);
});
