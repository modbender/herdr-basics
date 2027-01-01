import { expect, test } from "bun:test";
import { distros, folderName, spaceFor, withRecent, wslPath } from "./folders.js";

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
