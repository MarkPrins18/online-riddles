"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { SNIPPERS_FRAGMENT_COUNT } from "@/lib/game/snippers";

// The card is cut in a 3 × 2 grid: piece i is fragment i + 1, in reading
// order. The card face itself shows nothing secret (title and a "?"), so
// which slot is which number leaks nothing.
const COLS = 3;
const ROWS = 2;

type Phase = "enter" | "cutH" | "cutV1" | "cutV2" | "split" | "fly" | "out";

// When each phase starts, in ms after the intro mounts.
const TIMELINE: [Phase, number][] = [
  ["cutH", 700],
  ["cutV1", 1250],
  ["cutV2", 1650],
  ["split", 2100],
  ["fly", 2700],
  ["out", 3600],
];
const DONE_AT_MS = 3950;

// How far the paper springs apart on each side of a cut, in px.
const CUT_GAP = 5;

// Where the scissors travel during each cut, as fractions of the card.
const CUTS: Record<"cutH" | "cutV1" | "cutV2", { from: [number, number]; to: [number, number]; ms: number }> = {
  cutH: { from: [-0.06, 0.5], to: [1.06, 0.5], ms: 450 },
  cutV1: { from: [1 / 3, -0.08], to: [1 / 3, 1.08], ms: 300 },
  cutV2: { from: [2 / 3, -0.08], to: [2 / 3, 1.08], ms: 300 },
};

/** When the scissors (moving linearly along `cut`) reach `fraction` of the way across the card. */
function reachMs(cut: { from: [number, number]; to: [number, number]; ms: number }, axis: 0 | 1, fraction: number) {
  const start = cut.from[axis];
  const end = cut.to[axis];
  return Math.max(0, ((fraction - start) / (end - start)) * cut.ms);
}

function phaseIndex(phase: Phase): number {
  return ["enter", ...TIMELINE.map(([p]) => p)].indexOf(phase);
}

/** Centre of the first visible element matching `selector`, or null. */
function visibleCentre(selector: string): { x: number; y: number } | null {
  for (const el of document.querySelectorAll(selector)) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }
  return null;
}

/**
 * The start of a Snippers round: everyone sees the same case card, face
 * down with a big "?". A pair of scissors cuts it into six pieces, mine
 * light up with their number, and every piece flies off — mine to my hand,
 * the rest to the other players. Purely decorative: the game is already
 * running underneath, and it can be skipped (button or Escape).
 */
export function SnippersIntro({
  title,
  myPositions,
  onDone,
}: {
  title: string;
  /** Fragment numbers (1–6) dealt to me; empty for spectators or an empty hand. */
  myPositions: number[];
  onDone: () => void;
}) {
  const t = useTranslations("Snippers");
  const [phase, setPhase] = useState<Phase>("enter");
  const [size] = useState(() => {
    const width = Math.min(typeof window === "undefined" ? 560 : window.innerWidth * 0.9, 560);
    return { w: Math.round(width), h: Math.round((width * 2) / 3) };
  });
  const [flights, setFlights] = useState<{ dx: number; dy: number }[] | null>(null);
  const pieceRefs = useRef<(HTMLDivElement | null)[]>([]);
  const onDoneRef = useRef(onDone);
  // Read at "fly" time; kept in a ref so a parent re-render (a new array
  // every time) doesn't restart the whole timeline.
  const myPositionsRef = useRef(myPositions);

  useEffect(() => {
    onDoneRef.current = onDone;
    myPositionsRef.current = myPositions;
  });

  useEffect(() => {
    const timers = TIMELINE.map(([next, at]) =>
      window.setTimeout(() => {
        if (next === "fly") {
          // Measured at the last moment: the game underneath has laid out
          // by now, so the hand and the player list are where they'll stay.
          const hand = visibleCentre("[data-snippers-hand]");
          const others = visibleCentre("[data-snippers-players]");
          setFlights(
            pieceRefs.current.map((el, i) => {
              const rect = el?.getBoundingClientRect();
              if (!rect) return { dx: 0, dy: 0 };
              const mine = myPositionsRef.current.includes(i + 1);
              const target = (mine ? hand : others) ?? { x: window.innerWidth / 2, y: mine ? window.innerHeight : -200 };
              return { dx: target.x - (rect.left + rect.width / 2), dy: target.y - (rect.top + rect.height / 2) };
            })
          );
        }
        setPhase(next);
      }, at)
    );
    timers.push(window.setTimeout(() => onDoneRef.current(), DONE_AT_MS));
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, []);

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") onDoneRef.current();
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);

  const step = phaseIndex(phase);
  const pieceW = size.w / COLS;
  const pieceH = size.h / ROWS;
  const cut = phase === "cutH" || phase === "cutV1" || phase === "cutV2" ? CUTS[phase] : null;
  const caption =
    step >= phaseIndex("split")
      ? myPositions.length > 0
        ? t("introYours", { count: myPositions.length })
        : t("introNone")
      : t("introCutting");

  return (
    <div
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center gap-6 bg-black/85 px-4 transition-opacity duration-300 ${
        phase === "out" ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      <p className="sr-only" aria-live="polite">
        {caption}
      </p>

      <div className="snippers-card-in relative" style={{ width: size.w, height: size.h }} aria-hidden="true">
        {/* Shows through the cuts while the paper parts; gone once the
            pieces fly, so they leave nothing behind. */}
        <div
          className="absolute inset-0 rounded-md bg-[#0b0b0b] transition-opacity duration-200"
          style={{ opacity: step >= phaseIndex("fly") ? 0 : 1 }}
        />

        {Array.from({ length: SNIPPERS_FRAGMENT_COUNT }, (_, i) => {
          const col = i % COLS;
          const row = Math.floor(i / COLS);
          const mine = myPositions.includes(i + 1);
          const split = step >= phaseIndex("split");
          const flight = step >= phaseIndex("fly") && flights ? flights[i] : null;

          // The paper parts right where the scissors are: each piece moves
          // the moment the blades pass its middle, not all at once after.
          const cutH = step >= phaseIndex("cutH");
          const cutV1 = step >= phaseIndex("cutV1");
          const cutV2 = step >= phaseIndex("cutV2");
          const offsetY = cutH ? (row === 0 ? -CUT_GAP : CUT_GAP) : 0;
          const offsetX = (cutV1 && col === 0 ? -CUT_GAP * 1.6 : 0) + (cutV2 && col === 2 ? CUT_GAP * 1.6 : 0);
          const delayY = step === phaseIndex("cutH") ? reachMs(CUTS.cutH, 0, (col + 0.5) / COLS) : 0;
          const vCut = col === 0 ? CUTS.cutV1 : CUTS.cutV2;
          const delayX = step === phaseIndex(col === 0 ? "cutV1" : "cutV2") ? reachMs(vCut, 1, (row + 0.5) / ROWS) : 0;
          // After the last cut the pieces fall slightly apart.
          const driftX = split ? (col - 1) * 8 : 0;
          const driftY = split ? (row - 0.5) * 10 : 0;
          const tilt = split ? ((i * 37) % 7) - 3 : 0;

          return (
            <div
              key={i}
              ref={(el) => {
                pieceRefs.current[i] = el;
              }}
              className="absolute"
              style={{
                left: col * pieceW,
                top: row * pieceH,
                width: pieceW,
                height: pieceH,
                transform: flight
                  ? `translate(${flight.dx}px, ${flight.dy}px) scale(${mine ? 0.35 : 0.2}) rotate(${tilt * 3}deg)`
                  : "none",
                opacity: flight && !mine ? 0 : 1,
                transition: flight
                  ? `transform 650ms cubic-bezier(0.55, 0, 0.3, 1) ${i * 50}ms, opacity 400ms ease-in ${250 + i * 50}ms`
                  : "none",
              }}
            >
              <div
                className="h-full w-full"
                style={{
                  transform: `translateY(${offsetY}px)`,
                  transition: `transform 160ms cubic-bezier(0.2, 0.9, 0.3, 1.4) ${delayY}ms`,
                }}
              >
                <div
                  className="relative h-full w-full overflow-hidden"
                  style={{
                    transform: `translate(${offsetX + driftX}px, ${driftY}px) rotate(${tilt}deg)`,
                    transition: split
                      ? "transform 380ms cubic-bezier(0.2, 0.9, 0.3, 1.2)"
                      : `transform 160ms cubic-bezier(0.2, 0.9, 0.3, 1.4) ${delayX}ms`,
                  }}
                >
                  {/* The whole card, shifted so this piece shows its own slice. */}
                  <div
                    className="absolute"
                    style={{ width: size.w, height: size.h, left: -col * pieceW, top: -row * pieceH }}
                  >
                    <CardFace title={title} question={t("introQuestion")} label={t("introLabel")} />
                  </div>
                  {split && (
                    <div
                      className={`absolute inset-0 flex items-center justify-center transition-colors duration-300 ${
                        mine ? "bg-accent/90" : "bg-ink/55"
                      }`}
                    >
                      {mine && <span className="font-display text-5xl text-ink">#{i + 1}</span>}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {/* Cut lines: dashed until the scissors pass, then a dark gap. */}
        {step < phaseIndex("split") && (
          <>
            <CutLine orientation="h" at={0.5} cut={step >= phaseIndex("cutH")} ms={CUTS.cutH.ms} />
            <CutLine orientation="v" at={1 / 3} cut={step >= phaseIndex("cutV1")} ms={CUTS.cutV1.ms} />
            <CutLine orientation="v" at={2 / 3} cut={step >= phaseIndex("cutV2")} ms={CUTS.cutV2.ms} />
          </>
        )}

        {cut && <Scissors key={phase} from={cut.from} to={cut.to} ms={cut.ms} size={size} vertical={phase !== "cutH"} />}
      </div>

      <p className="font-display text-2xl uppercase tracking-[0.04em] text-text-primary" aria-hidden="true">
        {caption}
      </p>
      <button
        type="button"
        onClick={() => onDoneRef.current()}
        className="cursor-pointer text-sm font-bold text-text-secondary underline underline-offset-2 hover:text-accent"
      >
        {t("introSkip")}
      </button>
    </div>
  );
}

function CardFace({ title, question, label }: { title: string; question: string; label: string }) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-2 rounded-md bg-paper px-6 text-center text-ink">
      <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-ink/60">{label}</p>
      <p className="font-display text-[clamp(22px,5vw,34px)] uppercase leading-[0.95]">{title}</p>
      <p className="font-display text-[clamp(70px,18vw,120px)] leading-none">?</p>
      <p className="text-sm font-bold text-ink/70">{question}</p>
    </div>
  );
}

function CutLine({ orientation, at, cut, ms }: { orientation: "h" | "v"; at: number; cut: boolean; ms: number }) {
  const horizontal = orientation === "h";
  const position = horizontal
    ? { left: 0, right: 0, top: `calc(${at * 100}% - 1px)`, height: 2 }
    : { top: 0, bottom: 0, left: `calc(${at * 100}% - 1px)`, width: 2 };
  return (
    <div
      className="pointer-events-none absolute"
      style={{
        ...position,
        backgroundImage: `repeating-linear-gradient(${horizontal ? "90deg" : "180deg"}, rgba(17,17,17,0.55) 0 8px, transparent 8px 14px)`,
        // The dashes disappear behind the scissors: from there on it's a
        // real cut (the paper itself parts, see the pieces above).
        clipPath: cut ? (horizontal ? "inset(0 0 0 100%)" : "inset(100% 0 0 0)") : "inset(0 0 0 0)",
        transition: `clip-path ${ms}ms linear`,
      }}
    />
  );
}

function Scissors({
  from,
  to,
  ms,
  size,
  vertical,
}: {
  from: [number, number];
  to: [number, number];
  ms: number;
  size: { w: number; h: number };
  vertical: boolean;
}) {
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    // One frame at the start point first, so the transition has something to run from.
    const frame = requestAnimationFrame(() => setMoved(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const [x, y] = moved ? to : from;

  return (
    <div
      className="pointer-events-none absolute left-0 top-0"
      style={{
        transform: `translate(${x * size.w - 45}px, ${y * size.h - 45}px) rotate(${vertical ? 90 : 0}deg)`,
        transition: moved ? `transform ${ms}ms linear` : "none",
      }}
    >
      <svg width="90" height="90" viewBox="0 0 56 56" className="drop-shadow-[0_3px_4px_rgba(0,0,0,0.6)]">
        {/* Blades point right (the cutting direction), handles trail left. */}
        <g className="scissors-blade-top" style={{ transformOrigin: "26px 28px" }}>
          <path d="M26 28 L55 23 Q56 25 55 26.8 Z" fill="#d9d9d9" stroke="#111" strokeWidth="1" />
          <circle cx="11" cy="18" r="7" fill="none" stroke="#f6c326" strokeWidth="4" />
          <path d="M16 22 L26 28" stroke="#f6c326" strokeWidth="4" strokeLinecap="round" />
        </g>
        <g className="scissors-blade-bottom" style={{ transformOrigin: "26px 28px" }}>
          <path d="M26 28 L55 33 Q56 31 55 29.2 Z" fill="#bdbdbd" stroke="#111" strokeWidth="1" />
          <circle cx="11" cy="38" r="7" fill="none" stroke="#f6c326" strokeWidth="4" />
          <path d="M16 34 L26 28" stroke="#f6c326" strokeWidth="4" strokeLinecap="round" />
        </g>
        <circle cx="26" cy="28" r="2.2" fill="#111" />
      </svg>
    </div>
  );
}
