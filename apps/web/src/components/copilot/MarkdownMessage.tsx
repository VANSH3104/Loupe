import { useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy, FileCode2 } from "lucide-react";

interface MarkdownMessageProps {
  content: string;
  isStreaming?: boolean;
  className?: string;
}

function CodeBlock({
  language,
  code,
}: {
  language?: string;
  code: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard?.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="my-2 rounded-lg overflow-hidden border border-white/[0.08] bg-[#0c0d10] shadow-sm">
      <div className="flex items-center justify-between px-2.5 py-1.5 bg-white/[0.03] border-b border-white/[0.06] text-[10px] text-zinc-400">
        <span className="inline-flex items-center gap-1.5 font-mono uppercase tracking-wider text-zinc-400">
          <FileCode2 className="w-3 h-3 text-indigo-400/80" />
          {language || "code"}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-white/[0.07] text-zinc-400 hover:text-zinc-200 transition cursor-pointer"
          title="Copy code"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-emerald-400" />
              <span className="text-emerald-400">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-2.5 overflow-x-auto text-[11.5px] leading-relaxed font-mono text-zinc-200 m-0 bg-transparent border-0">
        <code>{code}</code>
      </pre>
    </div>
  );
}

/**
 * Renders assistant markdown with GFM tables/lists, copyable code blocks,
 * and an optional smooth typing reveal when streaming live.
 */
export function MarkdownMessage({
  content,
  isStreaming = false,
  className = "",
}: MarkdownMessageProps) {
  const [visibleLen, setVisibleLen] = useState(() =>
    isStreaming ? 0 : content.length
  );

  useEffect(() => {
    if (!isStreaming) {
      setVisibleLen(content.length);
      return;
    }
    if (visibleLen >= content.length) return;

    const timer = window.setInterval(() => {
      setVisibleLen((prev) => {
        if (prev >= content.length) {
          window.clearInterval(timer);
          return prev;
        }
        const remaining = content.length - prev;
        const step = Math.max(2, Math.min(14, Math.ceil(remaining / 6)));
        return Math.min(content.length, prev + step);
      });
    }, 18);

    return () => window.clearInterval(timer);
  }, [content, isStreaming, visibleLen]);

  const displayedText = useMemo(() => {
    if (!isStreaming || visibleLen >= content.length) return content;
    return content.slice(0, visibleLen);
  }, [content, isStreaming, visibleLen]);

  const showCursor = isStreaming && visibleLen < content.length;

  return (
    <div
      className={`prose prose-invert prose-xs max-w-none break-words leading-relaxed text-[13px] prose-p:my-1.5 prose-headings:my-2 prose-headings:font-semibold prose-headings:text-zinc-100 prose-ul:my-1.5 prose-ol:my-1.5 prose-li:my-0.5 prose-strong:text-zinc-100 prose-blockquote:border-l-indigo-400/50 prose-blockquote:text-zinc-300 prose-blockquote:my-2 prose-code:text-indigo-300 prose-code:bg-white/[0.06] prose-code:px-1 prose-code:py-0.5 prose-code:rounded prose-code:text-[11.5px] prose-code:before:content-none prose-code:after:content-none prose-a:text-indigo-400 prose-a:no-underline hover:prose-a:underline prose-table:text-xs prose-th:border-white/[0.08] prose-th:bg-white/[0.03] prose-th:px-2 prose-th:py-1 prose-td:border-white/[0.06] prose-td:px-2 prose-td:py-1 ${className}`}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre({ children }) {
            return <>{children}</>;
          },
          code({ className: codeClassName, children, ...props }) {
            const match = /language-([^\s]+)/.exec(codeClassName || "");
            const raw = String(children).replace(/\n$/, "");
            const isBlock = Boolean(match) || raw.includes("\n");
            if (isBlock) {
              return <CodeBlock language={match?.[1]} code={raw} />;
            }
            return (
              <code className={codeClassName} {...props}>
                {children}
              </code>
            );
          },
        }}
      >
        {displayedText}
      </ReactMarkdown>
      {showCursor && (
        <span
          aria-hidden="true"
          className="inline-block w-1.5 h-3.5 ml-0.5 align-middle bg-indigo-400 animate-pulse rounded-[1px]"
        />
      )}
    </div>
  );
}
