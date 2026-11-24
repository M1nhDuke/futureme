/**
 * A small, safe markdown renderer for letters.
 *
 * Supported: # headings, paragraphs (single line breaks are kept), **bold**,
 * *italic* / _italic_, ~~strikethrough~~, `code`, ``` fenced code blocks,
 * [links](https://…), - bullet lists, 1. numbered lists, > blockquotes, --- rules.
 *
 * Safety: every piece of text is HTML-escaped before any tags are added, so raw
 * HTML in a letter is shown as text and never executed. Links only allow
 * http(s) and mailto URLs.
 */

const LIST_ITEM = /^\s*([-*+]|\d{1,9}[.)])\s+(.*)$/;
const FENCE = /^\s*(```|~~~)/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const QUOTE = /^\s*>/;
const PLACEHOLDER = /\u0000(\d+)\u0000/g;

export function renderMarkdown(source: string): string {
  const lines = source.replace(/\r\n?/g, "\n").replace(/\u0000/g, "").split("\n");
  return renderBlocks(lines);
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderBlocks(lines: string[]): string {
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;

    if (line.trim() === "") {
      i++;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.trim().startsWith(fence[1]!)) code.push(lines[i++]!);
      i++; // closing fence (or end of input)
      out.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      const level = heading[1]!.length;
      out.push(`<h${level}>${inline(heading[2]!)}</h${level}>`);
      i++;
      continue;
    }

    if (RULE.test(line)) {
      out.push("<hr>");
      i++;
      continue;
    }

    if (QUOTE.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i]!)) quoted.push(lines[i++]!.replace(/^\s*>\s?/, ""));
      out.push(`<blockquote>${renderBlocks(quoted)}</blockquote>`);
      continue;
    }

    const first = LIST_ITEM.exec(line);
    if (first) {
      const ordered = /\d/.test(first[1]!);
      const items: string[] = [];
      while (i < lines.length) {
        const item = LIST_ITEM.exec(lines[i]!);
        if (item && /\d/.test(item[1]!) === ordered) {
          items.push(item[2]!);
        } else if (!item && items.length > 0 && /^\s{2,}\S/.test(lines[i]!)) {
          items[items.length - 1] += ` ${lines[i]!.trim()}`; // indented continuation line
        } else {
          break;
        }
        i++;
      }
      const tag = ordered ? "ol" : "ul";
      const start = ordered ? parseInt(first[1]!, 10) : 1;
      const startAttr = start !== 1 ? ` start="${start}"` : "";
      out.push(`<${tag}${startAttr}>${items.map((item) => `<li>${inline(item)}</li>`).join("")}</${tag}>`);
      continue;
    }

    const paragraph: string[] = [];
    while (i < lines.length && lines[i]!.trim() !== "" && (paragraph.length === 0 || !startsBlock(lines[i]!))) {
      paragraph.push(lines[i++]!.trim());
    }
    out.push(`<p>${paragraph.map(inline).join("<br>\n")}</p>`);
  }

  return out.join("\n");
}

function startsBlock(line: string): boolean {
  return FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || LIST_ITEM.test(line);
}

/** Inline formatting for one line of text. Code spans and links are stashed so emphasis can't touch their insides. */
function inline(text: string): string {
  const stash: string[] = [];
  const keep = (html: string) => `\u0000${stash.push(html) - 1}\u0000`;

  let s = text.replace(/`([^`]+)`/g, (_, code: string) => keep(`<code>${escapeHtml(code)}</code>`));
  s = escapeHtml(s);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label: string, url: string) =>
    isSafeUrl(url) ? keep(`<a href="${url}" rel="noopener noreferrer">${emphasis(label)}</a>`) : match,
  );
  s = emphasis(s);

  const restore = (html: string): string => html.replace(PLACEHOLDER, (_, n: string) => restore(stash[Number(n)]!));
  return restore(s);
}

function emphasis(s: string): string {
  return s
    .replace(/\*\*(?=\S)(.*?\S)\*\*/g, "<strong>$1</strong>")
    .replace(/__(?=\S)(.*?\S)__/g, "<strong>$1</strong>")
    .replace(/\*(?=\S)(.*?\S)\*/g, "<em>$1</em>")
    .replace(/(^|[^\w])_(?=\S)(.*?\S)_(?!\w)/g, "$1<em>$2</em>")
    .replace(/~~(?=\S)(.*?\S)~~/g, "<del>$1</del>");
}

/** `url` is already HTML-escaped, so it can't break out of the attribute; this just restricts the scheme. */
function isSafeUrl(url: string): boolean {
  return /^(https?:\/\/|mailto:)/i.test(url);
}
