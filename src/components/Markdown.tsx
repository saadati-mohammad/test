"use client";

import { memo, useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import { Check, Copy } from "lucide-react";

/* ------------------------------ استخراج متن از ReactNode ------------------------------ */

function nodeToText(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeToText).join("");
  if (typeof node === "object" && "props" in node) {
    const props = (node as { props?: { children?: ReactNode } }).props;
    return nodeToText(props?.children);
  }
  return "";
}

function detectLanguage(children: ReactNode): string {
  // rehype-highlight کلاس language-xxx را روی <code> می‌گذارد
  const child = Array.isArray(children) ? children[0] : children;
  if (child && typeof child === "object" && "props" in child) {
    const cls: string = (child as { props?: { className?: string } }).props?.className ?? "";
    const m = /language-([\w+-]+)/.exec(cls);
    if (m) return m[1];
  }
  return "";
}

/* ------------------------------ دکمه کپی ------------------------------ */

function CopyButton({ text, className = "" }: { text: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };
  return (
    <button
      type="button"
      onClick={copy}
      title={copied ? "کپی شد!" : "کپی کد"}
      aria-label="کپی کد"
      className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors ${className}`}
    >
      {copied ? <Check size={13} /> : <Copy size={13} />}
      <span>{copied ? "کپی شد" : "کپی"}</span>
    </button>
  );
}

/* ------------------------------ کامپوننت اصلی ------------------------------ */

function MarkdownImpl({ content }: { content: string }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[[rehypeHighlight, { detect: true, ignoreMissing: true }]]}
        components={{
          pre({ children }) {
            const lang = detectLanguage(children);
            const code = nodeToText(children);
            return (
              <div className="code-block my-4 overflow-hidden rounded-xl border border-[#2c2b26] bg-[#161613] shadow-sm" dir="ltr">
                <div className="flex items-center justify-between border-b border-[#2c2b26] bg-[#1e1d1a] px-3.5 py-1.5">
                  <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-[#9b978a]">
                    {lang || "code"}
                  </span>
                  <CopyButton text={code} className="text-[#b7b3a5] hover:bg-white/10 hover:text-white" />
                </div>
                <pre>{children}</pre>
              </div>
            );
          },
          a({ children, href }) {
            return (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            );
          },
          table({ children }) {
            return (
              <div className="my-3 w-full overflow-x-auto">
                <table>{children}</table>
              </div>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

export const Markdown = memo(MarkdownImpl, (a, b) => a.content === b.content);
