import { describe, expect, it } from "vitest";
import { renderMarkdown } from "../src/markdown";

describe("renderMarkdown", () => {
  it("renders common formatting", () => {
    const html = renderMarkdown(
      [
        "# Dear me",
        "",
        "This is **bold**, *italic*, _also italic_, ~~gone~~ and `code`.",
        "",
        "- one",
        "- two",
        "",
        "3. three",
        "4. four",
        "",
        "> a quote",
        "",
        "---",
        "",
        "```",
        "<b>not bold</b>",
        "```",
        "",
        "[my site](https://example.com/a?b=1&c=2)",
      ].join("\n"),
    );
    expect(html).toContain("<h1>Dear me</h1>");
    expect(html).toContain(
      "<p>This is <strong>bold</strong>, <em>italic</em>, <em>also italic</em>, <del>gone</del> and <code>code</code>.</p>",
    );
    expect(html).toContain("<ul><li>one</li><li>two</li></ul>");
    expect(html).toContain('<ol start="3"><li>three</li><li>four</li></ol>');
    expect(html).toContain("<blockquote><p>a quote</p></blockquote>");
    expect(html).toContain("<hr>");
    expect(html).toContain("<pre><code>&lt;b&gt;not bold&lt;/b&gt;</code></pre>");
    expect(html).toContain('<a href="https://example.com/a?b=1&amp;c=2" rel="noopener noreferrer">my site</a>');
  });

  it("keeps single line breaks inside a paragraph", () => {
    expect(renderMarkdown("Roses are red\nViolets are blue")).toBe("<p>Roses are red<br>\nViolets are blue</p>");
  });

  it("leaves snake_case and lone asterisks alone", () => {
    expect(renderMarkdown("my_file_name and 2 * 3 * 4")).toBe("<p>my_file_name and 2 * 3 * 4</p>");
  });

  it("doesn't format inside code spans", () => {
    expect(renderMarkdown("`**not bold**`")).toBe("<p><code>**not bold**</code></p>");
  });

  describe("safety", () => {
    it("escapes raw HTML", () => {
      expect(renderMarkdown('<script>alert("x")</script>')).toBe(
        "<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</p>",
      );
      expect(renderMarkdown("<img src=x onerror=alert(1)>")).not.toContain("<img");
    });

    it("only links http(s) and mailto URLs", () => {
      expect(renderMarkdown("[x](javascript:alert(1))")).not.toContain("<a");
      expect(renderMarkdown("[x](data:text/html,hi)")).not.toContain("<a");
      expect(renderMarkdown("[x](mailto:me@example.com)")).toContain('<a href="mailto:me@example.com"');
    });

    it("can't break out of the href attribute", () => {
      const html = renderMarkdown('[x](https://example.com/"onmouseover="alert(1))');
      expect(html).not.toContain('"onmouseover');
      expect(html).toContain("&quot;onmouseover=&quot;");
    });

    it("escapes HTML inside link text and headings", () => {
      expect(renderMarkdown("[<b>hi</b>](https://example.com)")).toContain(">&lt;b&gt;hi&lt;/b&gt;</a>");
      expect(renderMarkdown("# <i>x</i>")).toBe("<h1>&lt;i&gt;x&lt;/i&gt;</h1>");
    });
  });
});
