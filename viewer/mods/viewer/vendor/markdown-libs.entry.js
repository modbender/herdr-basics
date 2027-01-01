// Source of markdown-libs.js. In an empty folder: bun add --exact marked@18.4.5 highlight.js@11.13.0 gemoji@8.1.0 && bun build markdown-libs.entry.js --minify --format=esm --outfile=markdown-libs.js
import { Lexer } from "marked";
import hljs from "highlight.js/lib/common";
import powershell from "highlight.js/lib/languages/powershell";
import dos from "highlight.js/lib/languages/dos";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import cmake from "highlight.js/lib/languages/cmake";
import dart from "highlight.js/lib/languages/dart";
import glsl from "highlight.js/lib/languages/glsl";
import elixir from "highlight.js/lib/languages/elixir";
import scala from "highlight.js/lib/languages/scala";
import nginx from "highlight.js/lib/languages/nginx";
import { nameToEmoji } from "gemoji";
for (const [name, language] of Object.entries({ powershell, dos, dockerfile, cmake, dart, glsl, elixir, scala, nginx })) hljs.registerLanguage(name, language);
export const emoji = nameToEmoji;
// Both parsers go a call down for each level, and Herdr's whole process ends when its stack is full
// (herdr-app issue 2154). So levels are counted, and a text with more of them is refused.
export const MOST = 24;
let depth = 0;
class Counted extends Lexer {
  down(read) {
    if (++depth > MOST) throw new Error("nested too deep");
    try { return read(); } finally { depth--; }
  }
  blockTokens(...args) { return this.down(() => super.blockTokens(...args)); }
  inlineTokens(...args) { return this.down(() => super.inlineTokens(...args)); }
}
// `links`: { name: { href, title } }, addresses named elsewhere in the file. `level`: how deep the text stands already.
export function lex(text, links, level = 0) {
  const lexer = new Counted({ gfm: true });
  Object.assign(lexer.tokens.links, links);
  depth = level;
  return lexer.lex(text);
}
// highlight.js' own tree of scopes is turned into HTML by recursion. This keeps a list: [{ text, scope }].
class Flat {
  constructor() { this.parts = []; this.scopes = []; }
  addText(text) { if (text) this.parts.push({ text, scope: this.scopes.at(-1) ?? null }); }
  startScope(scope) { this.scopes.push(scope ?? this.scopes.at(-1)); }
  endScope() { this.scopes.pop(); }
  openNode(scope) { this.startScope(scope); }
  closeNode() { this.endScope(); }
  __addSublanguage({ parts }, name) { for (const { text, scope } of parts) this.parts.push({ text, scope: scope ?? (name ? `language:${name}` : this.scopes.at(-1) ?? null) }); }
  finalize() { return true; }
  closeAllNodes() {}
  toHTML() { return ""; }
}
hljs.configure({ __emitter: Flat });
// [[{ text, scope }]] by line, or null for an unknown language.
export function highlight(code, language) {
  if (!hljs.getLanguage(language)) return null;
  const lines = [[]];
  for (const { text, scope } of hljs.highlight(code, { language, ignoreIllegals: true })._emitter.parts)
    text.split("\n").forEach((text, i) => { if (i) lines.push([]); if (text) lines.at(-1).push({ text, scope }); });
  return lines;
}
