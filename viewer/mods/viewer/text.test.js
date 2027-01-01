import { expect, test } from "bun:test";
import { canCopy, formatted, harmless, nestsDeep, same, linkedFile, extension, fileName, folderOf, isPicture, offsetOf, tooBig, unpack, withDrives } from "./text.js";

test("text", () => {
  for (const raw of ["", "a\nb\n", "a\r\nb\r\n", "\uFEFFa\r\nb", "a\r\nb\nc", "a\rb\r\nc", "\n\r\n", "\r\n\r\n"]) {
    const { text, back } = unpack(raw);
    expect(back(text)).toBe(raw);
  }
  expect(unpack("a\r\nb\r\n").text).toBe("a\nb\n");
  expect(unpack("a\r\nb\nc").text).toBe("a\r\nb\nc");
  expect(unpack("a\n").back("a\r\nb\n")).toBe("a\nb\n");
  expect(offsetOf("ab\ncd\nef", 2, 2)).toBe(4);
  expect(offsetOf("ab\ncd\nef", 2, 99)).toBe(5);
  expect(offsetOf("ab\ncd", 99)).toBe(3);
  expect(fileName("D:\\a\\b.TXT")).toBe("b.TXT");
  expect(folderOf("D:\\a\\b.txt")).toBe("D:\\a");
  expect(folderOf("D:/b.txt")).toBe("D:/");
  expect(extension(".gitignore")).toBe("gitignore");
  expect(withDrives("/a (1)/x.png.", "at D:/a (1)/x.png.")).toEqual(["D:/a (1)/x.png"]);
  expect(withDrives("/a/x.js:4:2", "E:/a/x.js:4:2")).toEqual(["E:/a/x.js"]);
  expect(withDrives("/a/x.js", "/a/x.js https:/a/x.js")).toEqual([""]);
  expect(withDrives("src/x.js", "D:src/x.js")).toEqual([]);
  expect(isPicture("C:/x/A.PNG")).toBe(true);
});

test("Markdown helpers", () => {
  expect(formatted("---\na: 1\n---\n# T")).toBe("~~~~~~yaml\na: 1\n~~~~~~\n# T");
  expect(formatted("# T\n---\na\n---")).toBe("# T\n---\na\n---");
  expect(linkedFile("./x%20y.md", "D:/p/a.md")).toBe("D:/p/x y.md");
  expect(linkedFile("../../../q.md", "D:/p/a.md")).toBe("D:/q.md");
  expect(linkedFile("file:///C:/a/b.md", "D:/p/a.md")).toBe("C:/a/b.md");
  expect(linkedFile("//srv/x", "D:/p/a.md")).toBe(null);
});


test("a click two paths can have meant", () => {
  expect(withDrives("/p/r.md", "cp C:/p/r.md D:/p/r.md")).toEqual(["C:/p/r.md", "D:/p/r.md"]);
  expect(withDrives("/a/x.js", "E:/a/x.jsx F:/a/x.js.map /a/x.js")).toEqual([""]);
  expect(withDrives("/a/x.js", "d:/a/x.js, D:/a/x.js.")).toEqual(["D:/a/x.js"]);
  expect(formatted("---\n\n# T\n\n---\nEnd")).toBe("---\n\n# T\n\n---\nEnd");
  expect(linkedFile("x.md", "D:/a.md")).toBe("D:/x.md");
  expect([tooBig("a".repeat(1048576)), tooBig("\u20ac".repeat(349526)), tooBig("\ud83d\ude00".repeat(262144))]).toEqual([false, true, false]);
});
test("a link never leads to another server, nor carries a quote", () => {
  const wsl = "//wsl.localhost/Ubuntu/home/me/a.md";
  expect(linkedFile("../../../../evil.com/s/x.png", wsl)).toBe("//wsl.localhost/Ubuntu/evil.com/s/x.png");
  for (const url of ["//evil.com/s/x.png", "\\\\evil.com\\s\\x.png", "file://evil.com/s/x.png", "%2F%2Fevil.com/s/x.png"]) expect([linkedFile(url, wsl), linkedFile(url, wsl, "//wsl.localhost/Ubuntu/home")]).toEqual([null, null]);
  for (const url of ["C:/Windows/System32/calc.exe%22%20,/x.html", "a%00.png", "a%3Cb/c.png", "a:b/c.png"]) expect(linkedFile(url, "D:/p/a.md")).toBe(null);
  for (const path of ['C:/a" ,/x.html', "C:/a|b/x.png", "C:/a:b/x.png"]) expect(canCopy(path)).toBe(false);
  expect(linkedFile("/docs/x.png", "D:/p/q/a.md", "D:/p")).toBe("D:/p/docs/x.png"); expect(linkedFile("/../../x.png", "D:/p/q/a.md", "D:/p")).toBe("D:/x.png");
});

test("only pictures that hold all they show", () => {
  const ok = s => harmless(Uint8Array.from(s, c => c.charCodeAt(0))), svg = s => ok(`<?xml version="1.0"?><svg xmlns="x">${s}</svg>`);
  expect(ok("\x1f\x8b\x08\x08\0\0\0\0\0\x03<svg >\0packed")).toBe(false);
  for (const s of ["\x89PNG\r\n", "\xff\xd8\xff\xe0", "GIF89a", "RIFF1234WEBPVP8 ", "BM12"]) expect(ok(s)).toBe(true);
  for (const s of ["", "hello", "\x1f\x8b\x08svgz", "RIFF1234AVI "]) expect(ok(s)).toBe(false);
  for (const s of ["<path d='M0 0'/>", '<image href="data:image/png;base64,AA"/>', '<a href="https://x"><text>image</text></a>', "<linearGradient/>"]) expect([s, svg(s)]).toEqual([s, true]);
  for (const s of ['<image href="//h/s/a.png"/>', "<image xlink:href='\\\\h\\s\\a.png'/>", '<s:image href="http://h/a"/>', "<feImage href='a.png'/>", '<image href=" file://h/a"/>', '<image title=">" href="//h/a"/>', '<image href="&#47;/h/a"/>', '<image href="data:x" xlink:href="//h/a"/>', "<image href=//h/a", "<IMAGE HREF='//h/a'/>"]) expect([s, svg(s)]).toEqual([s, false]);
  expect(ok('<!DOCTYPE svg [<!ENTITY i "<image href=\'//h/a\'/>">]><svg>&i;</svg>')).toBe(false);
});

test("paths and deep nesting", () => {
  expect(same("D:\\A\\b.md", "d:/a/B.md")).toBe(true); expect(same("//wsl.localhost/U/A.md", "//wsl.localhost/U/a.md")).toBe(false); expect(same(null, "a")).toBe(false);
  for (const s of ["> ".repeat(99) + "x", "a\n" + " ".repeat(170) + "- x", "- ".repeat(99)]) expect(nestsDeep(s)).toBe(true);
  for (const s of ["", "- a\n  - b", "> > x", "word ".repeat(99)]) expect(nestsDeep(s)).toBe(false);
});
