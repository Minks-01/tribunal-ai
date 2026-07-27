"use client";

import { useState, useRef, useEffect } from "react";
import { ClipboardPaste, Play, Loader2, X } from "lucide-react";

interface Props {
  onSubmit: (code: string) => void;
  loading: boolean;
  onClear?: () => void;
  // Seeds the editor on mount (e.g. re-running with a generated secure
  // version). The parent forces a remount via `key` when it wants to
  // replace the editor's content programmatically.
  initialCode?: string;
  // Focuses the textarea as soon as this instance mounts (e.g. "start
  // over" clearing the editor for a new paste).
  autoFocus?: boolean;
}

export default function CodeInput({ onSubmit, loading, onClear, initialCode = "", autoFocus = false }: Props) {
  const [code, setCode] = useState(initialCode);
  const [isFocused, setIsFocused] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const lineNumbersRef = useRef<HTMLDivElement>(null);
  const analyseButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (autoFocus) {
      textareaRef.current?.focus();
    }
    // Only ever runs once per mount — this instance is recreated via `key`
    // whenever the parent wants a fresh autoFocus decision.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleScroll = () => {
    if (lineNumbersRef.current && textareaRef.current) {
      lineNumbersRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  };

  // After a paste grows the editor, nudge the page just enough that the
  // submit button stays reachable — never further than necessary. The
  // timeout (rather than rAF) lets the pasted value finish rendering first.
  const keepAnalyseButtonVisible = () => {
    setTimeout(() => {
      analyseButtonRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 0);
  };

  const lineCount = code.split("\n").length || 1;
  const lines = Array.from({ length: lineCount }, (_, i) => i + 1);

  const handleClear = () => {
    setCode("");
    onClear?.();
    textareaRef.current?.focus();
  };

  return (
    <div className="w-full">
      {/* Step label */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <span className="flex items-center justify-center w-6 h-6 rounded-full bg-stone-900 text-white text-[11px] font-semibold">
            1
          </span>
          <span className="text-[14px] font-semibold text-stone-800">Paste your code</span>
        </div>
        {code.length > 0 && (
          <button
            onClick={handleClear}
            className="flex items-center gap-1.5 text-[13px] font-semibold text-stone-700 hover:text-stone-900 hover:bg-stone-100 active:bg-stone-200 transition-colors rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-stone-900 px-2.5 py-1.5 -mr-2.5"
          >
            <X size={13} />
            Clear
          </button>
        )}
      </div>

      {/* Editor */}
      <div
        className={`
          relative rounded-xl bg-white overflow-hidden transition-all duration-200
          ${isFocused ? "ring-1 ring-stone-300 shadow-sm" : "shadow-[0_1px_2px_rgba(0,0,0,0.04)]"}
        `}
      >
        <div className="flex">
          {/* Line numbers */}
          <div
            ref={lineNumbersRef}
            className="py-5 pl-4 pr-0 bg-stone-50/60 text-right select-none overflow-hidden shrink-0"
            style={{ minWidth: "3rem" }}
          >
            {lines.map((n) => (
              <div
                key={n}
                className="text-[12px] text-stone-400 font-mono leading-[1.7] tabular-nums"
              >
                {n}
              </div>
            ))}
          </div>

          {/* Textarea */}
          <textarea
            ref={textareaRef}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            onFocus={() => setIsFocused(true)}
            onBlur={() => setIsFocused(false)}
            onScroll={handleScroll}
            onPaste={keepAnalyseButtonVisible}
            placeholder="// Paste your code here..."
            className="
              flex-1 py-5 pr-5 bg-white
              font-mono text-[13px] leading-[1.7] text-stone-800
              placeholder:text-stone-400
              focus:outline-none resize-none
            "
            style={{ minHeight: "18rem" }}
            spellCheck={false}
          />
        </div>

        {/* Paste button */}
        <button
          onClick={async () => {
            try {
              const text = await navigator.clipboard.readText();
              setCode(text);
              keepAnalyseButtonVisible();
            } catch {
              // ignore
            }
          }}
          className="absolute top-3 right-3 flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-white/90 text-stone-600 hover:text-stone-900 hover:bg-white transition-colors text-[11px] font-semibold shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-stone-900"
          title="Paste from clipboard"
          aria-label="Paste from clipboard"
        >
          <ClipboardPaste size={12} />
          Paste
        </button>
      </div>

      {/* Action bar */}
      <div className="flex items-center justify-between mt-6">
        <span className="text-[13px] text-stone-600 tabular-nums">
          {code.length > 0 ? `${code.length.toLocaleString()} characters` : "Ready for review"}
        </span>
        <button
          ref={analyseButtonRef}
          onClick={() => onSubmit(code)}
          disabled={loading || !code.trim()}
          className={`
            flex items-center gap-2 px-6 h-11 rounded-lg text-[14px] font-semibold
            transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-stone-900
            ${loading || !code.trim()
              ? "bg-stone-100 text-stone-400 cursor-not-allowed"
              : "bg-stone-900 text-white hover:bg-stone-800 active:scale-[0.98]"
            }
          `}
        >
          {loading ? (
            <>
              <Loader2 size={15} className="animate-spin" />
              Analysing...
            </>
          ) : (
            <>
              <Play size={15} fill="currentColor" />
              Analyse code
            </>
          )}
        </button>
      </div>
    </div>
  );
}
