import { describe, expect, it } from "vitest";
import { MarkdownPipe } from "./markdown.pipe";

describe("MarkdownPipe", () => {
  const pipe = new MarkdownPipe();

  it("renders markdown headings, bold and lists", () => {
    const html = pipe.transform("## سلام\n\nاین **مهم** است\n\n- یک\n- دو");
    expect(html).toContain("<h2");
    expect(html).toContain("<strong>مهم</strong>");
    expect(html).toContain("<li>یک</li>");
  });

  it("wraps code blocks with header, copy button and highlight classes", () => {
    const html = pipe.transform("```js\nconst x = 1 < 2;\n```");
    expect(html).toContain('class="code-block"');
    expect(html).toContain('class="code-copy"');
    expect(html).toContain("data-code=");
    expect(html).toContain("hljs");
    expect(html).toContain(">js<");
  });

  it("strips dangerous html (XSS protection)", () => {
    const html = pipe.transform('<script>alert("xss")</script>\n\n<img src=x onerror=alert(1)>');
    expect(html).not.toContain("<script");
    expect(html).not.toContain("onerror");
  });

  it("adds target=_blank and rel=noopener to links", () => {
    const html = pipe.transform("[رایان‌ای‌آی](https://example.com)");
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("returns empty string for null/undefined", () => {
    expect(pipe.transform(null)).toBe("");
    expect(pipe.transform(undefined)).toBe("");
  });
});
