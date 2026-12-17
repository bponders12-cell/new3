import { Check, Copy } from "lucide-react";
import { useState, type ReactNode } from "react";

interface MarkdownRendererProps {
  content: string;
}

function renderInline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(
        <strong key={match.index} className="font-semibold text-[#f5f5f7]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      const code = token.slice(1, -1);
      const isTsFile = code.endsWith(".ts") || code.endsWith(".tsx");
      parts.push(
        <code
          key={match.index}
          className="inline-flex items-center gap-1 rounded bg-[#18181d] px-1.5 py-0.5 font-mono text-[12.5px] text-[#93c5fd] border border-[#26262f]"
        >
          {isTsFile && <span className="text-[10px] font-semibold text-[#60a5fa]">TS</span>}
          {code}
        </code>,
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts;
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="my-3 overflow-hidden rounded-lg border border-[#23232b] bg-[#101014]">
      <div className="flex items-center justify-between border-b border-[#1d1d24] px-3.5 py-2 text-xs text-[#8a8a96]">
        <span className="font-mono">{language || "code"}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 text-xs text-[#9b9ba5] hover:text-[#f4f4f6] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 font-mono text-[13px] leading-relaxed text-[#e2e2e8]">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function MarkdownRenderer({ content }: MarkdownRendererProps) {
  const blocks: ReactNode[] = [];
  const lines = content.split("\n");
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.trim().startsWith("```")) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      blocks.push(<CodeBlock key={`code-${i}`} language={lang} code={codeLines.join("\n")} />);
      i += 1;
      continue;
    }

    // Bullet list
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="my-2.5 space-y-1.5 pl-4 text-[14.5px] leading-relaxed text-[#d4d4dc]">
          {items.map((item, idx) => (
            <li key={idx} className="list-disc marker:text-[#5c5c68]">
              {renderInline(item)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Heading
    const headingMatch = line.match(/^(#{1,3})\s+(.+)/);
    if (headingMatch) {
      blocks.push(
        <h3 key={`h-${i}`} className="mt-4 mb-1.5 text-[15px] font-semibold text-[#f4f4f6]">
          {renderInline(headingMatch[2])}
        </h3>,
      );
      i += 1;
      continue;
    }

    // Empty line
    if (line.trim() === "") {
      i += 1;
      continue;
    }

    // Regular paragraph
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !lines[i].trim().startsWith("```") &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !/^#{1,3}\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }

    blocks.push(
      <p key={`p-${i}`} className="my-2 text-[14.5px] leading-[1.65] text-[#d4d4dc]">
        {renderInline(paraLines.join(" "))}
      </p>,
    );
  }

  return <div className="space-y-1">{blocks}</div>;
}
