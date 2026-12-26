import React, { useEffect, useRef, useState } from "react";
import type { ChatMessage, ToolTraceEntry } from "../types";

const SUGGESTED_PROMPTS = [
  "Find spicy vegetarian food under ₹300.",
  "Show me Jain-friendly restaurants nearby.",
  "Order my usual food.",
  "Find something that arrives within 30 minutes.",
];

interface ChatPanelProps {
  messages: ChatMessage[];
  streamingText: string;
  liveStatus: string | null;
  liveTrace: ToolTraceEntry[];
  isStreaming: boolean;
  onSend: (text: string) => void;
}

function renderFormattedText(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return <code key={idx}>{part.slice(1, -1)}</code>;
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const ToolTraceBox: React.FC<{
  trace: ToolTraceEntry[];
  traceId: string;
  live?: boolean;
}> = ({ trace, traceId, live }) => {
  // Collapsed by default so the assistant's reply stays the main focus
  const [open, setOpen] = useState(false);
  if (trace.length === 0) return null;

  const stepLabel = `${trace.length} step${trace.length === 1 ? "" : "s"}`;
  const errorCount = trace.filter((t) => t.isError).length;
  const panelId = `trace-panel-${traceId}`;

  return (
    <div className={`trace-wrap ${open ? "open" : ""}`}>
      <button
        type="button"
        className="trace-toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="trace-chevron" aria-hidden="true">
          ▸
        </span>
        <span>
          {live ? `Genie is searching… (${stepLabel})` : `How Genie searched (${stepLabel})`}
        </span>
        {errorCount > 0 && (
          <span className="trace-err-count">{errorCount} blocked</span>
        )}
      </button>
      {open && (
        <div className="trace-list" id={panelId}>
          {trace.map((t, idx) => (
            <div key={`${traceId}-${idx}`} className={`trace-step ${t.status}`}>
              <span className="trace-tool">{t.tool}</span>
              <span className="trace-summary">{t.summary}</span>
              {t.status !== "running" && (
                <span className="trace-ms">{t.durationMs}ms</span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const ChatPanel: React.FC<ChatPanelProps> = ({
  messages,
  streamingText,
  liveStatus,
  liveTrace,
  isStreaming,
  onSend,
}) => {
  const [input, setInput] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamingText, liveTrace, liveStatus]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isStreaming) return;
    setInput("");
    onSend(trimmed);
  };

  return (
    <>
      <div className="chat-scroll">
        {messages.length === 0 && !isStreaming ? (
          <div className="welcome-box">
            <div className="welcome-avatar">🍜</div>
            <h1 className="welcome-title">Hey! I'm Genie 🍜</h1>
            <p className="welcome-sub">
              Tell me what you're craving, and I'll find something delicious for you.
            </p>
            <div className="prompt-grid">
              {SUGGESTED_PROMPTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  className="prompt-chip"
                  onClick={() => onSend(p)}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {messages.map((m) => (
              <div key={m.id} className={`msg-row ${m.role}`}>
                <div className="msg-bubble">{renderFormattedText(m.content)}</div>
                {m.role === "assistant" && m.tool_trace?.length > 0 && (
                  <ToolTraceBox trace={m.tool_trace} traceId={m.id} />
                )}
              </div>
            ))}

            {isStreaming && (
              <div className="msg-row assistant">
                <div className="msg-bubble">
                  {streamingText ? (
                    renderFormattedText(streamingText)
                  ) : (
                    <span style={{ color: "var(--text-secondary)" }}>
                      {liveStatus || "Genie is thinking..."}
                    </span>
                  )}
                </div>
                {liveTrace.length > 0 && (
                  <ToolTraceBox trace={liveTrace} traceId="live" live />
                )}
              </div>
            )}
          </>
        )}
        <div ref={endRef} />
      </div>

      <div className="composer-wrap">
        <form className="composer" onSubmit={submit}>
          <input
            type="text"
            placeholder="Ask Genie: e.g. Order something spicy under ₹300 that arrives in 30 minutes..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={isStreaming}
          />
          <button
            type="submit"
            className="btn-primary"
            disabled={isStreaming || !input.trim()}
          >
            {isStreaming ? "..." : "Send"}
          </button>
        </form>
      </div>
    </>
  );
};
