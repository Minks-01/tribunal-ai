"use client";

import { useState } from "react";
import { HelpCircle, ChevronDown } from "lucide-react";

export default function HowItWorks() {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex items-center gap-1.5 text-[13px] font-semibold text-stone-700 hover:text-stone-900 hover:bg-stone-100 active:bg-stone-200 transition-colors rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-stone-900 px-2.5 py-1.5 -ml-2.5"
      >
        <HelpCircle size={15} />
        How it works
        <ChevronDown size={13} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="mt-3 p-5 bg-white rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.04)] animate-fade-in">
          <ol className="space-y-3 text-[14px] text-stone-700 leading-relaxed">
            <li className="flex gap-3">
              <span className="text-stone-500 font-mono text-[13px] mt-0.5">1.</span>
              <span>Paste your code into the editor.</span>
            </li>
            <li className="flex gap-3">
              <span className="text-stone-500 font-mono text-[13px] mt-0.5">2.</span>
              <span>Three specialist agents independently review for bugs, security, and performance.</span>
            </li>
            <li className="flex gap-3">
              <span className="text-stone-500 font-mono text-[13px] mt-0.5">3.</span>
              <span>A deterministic consensus engine validates the evidence and decides: Deploy, Review, or Block.</span>
            </li>
            <li className="flex gap-3">
              <span className="text-stone-500 font-mono text-[13px] mt-0.5">4.</span>
              <span>Review the Executive Summary and detailed reports, then walk through the Fix Workflow or re-run.</span>
            </li>
          </ol>
        </div>
      )}
    </div>
  );
}
