"use client";

import { useEffect, useState } from "react";
import { usePrefersReducedMotion } from "@/lib/a11y/usePrefersReducedMotion";

type Example = { q: string; a: "yes" | "no" };
type Mode = "hold" | "erasing" | "typing";

const TYPE_MS = 45;
const ERASE_MS = 16;
const HOLD_QUOTE_MS = 3600;
const HOLD_ANSWER_MS = 2400;

/**
 * The homepage speech bubble, acting out a game: it opens on the example
 * case, then erases it and types the questions players would ask, each
 * answered with a little Yes/No stamp, and loops. The server renders the
 * case quote in full (so the static HTML reads fine and nothing mismatches
 * on hydration); everything after that is client-only.
 */
export function TypingSpeechBubble({
  quote,
  examples,
  yesLabel,
  noLabel,
  className = "",
}: {
  quote: string;
  examples: Example[];
  yesLabel: string;
  noLabel: string;
  className?: string;
}) {
  const reducedMotion = usePrefersReducedMotion();
  // index -1 is the case quote itself; 0..n-1 are the example questions.
  const [index, setIndex] = useState(-1);
  const [mode, setMode] = useState<Mode>("hold");
  const [chars, setChars] = useState(quote.length);

  const text = index < 0 ? quote : examples[index].q;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const nextIndex = index + 1 >= examples.length ? -1 : index + 1;
    const nextText = nextIndex < 0 ? quote : examples[nextIndex].q;

    if (mode === "hold") {
      timer = setTimeout(
        () => {
          if (reducedMotion) {
            // No typing: swap straight to the next line.
            setIndex(nextIndex);
            setChars(nextText.length);
          } else {
            setMode("erasing");
          }
        },
        index < 0 ? HOLD_QUOTE_MS : HOLD_ANSWER_MS
      );
    } else if (mode === "erasing") {
      timer = setTimeout(() => {
        if (chars > 0) {
          setChars(chars - 1);
        } else {
          setIndex(nextIndex);
          setMode("typing");
        }
      }, ERASE_MS);
    } else {
      timer = setTimeout(
        () => {
          if (chars < text.length) setChars(chars + 1);
          else setMode("hold");
        },
        chars === 0 ? 300 : TYPE_MS
      );
    }
    return () => clearTimeout(timer);
  }, [mode, chars, index, text, quote, examples, reducedMotion]);

  const answer = index >= 0 && mode === "hold" ? examples[index].a : null;

  return (
    <div className={className}>
      <p className="sr-only">{quote}</p>
      <p aria-hidden="true" className="min-h-[3em]">
        {text.slice(0, chars)}
        {mode !== "hold" && <span className="typewriter-caret" />}
        {answer && (
          <span
            key={index}
            className={`answer-stamp ml-2 px-2 py-px align-middle font-display text-[14px] uppercase tracking-[0.04em] text-ink ${
              answer === "yes" ? "bg-paper" : "bg-danger"
            }`}
          >
            {answer === "yes" ? yesLabel : noLabel}
          </span>
        )}
      </p>
    </div>
  );
}
