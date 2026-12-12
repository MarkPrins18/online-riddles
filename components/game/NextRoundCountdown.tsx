import { useTranslations } from "next-intl";

/**
 * Non-blocking bottom bar — visible to every player, not just the host.
 * Anchored to the bottom edge (not centered in the viewport) so it never
 * covers the in-flow SolutionReveal text above it, which on narrow screens
 * (single-column layout below xl) often sits right in the viewport middle.
 *
 * `action` is the host's "next case now" button. It lives here, not only at
 * the bottom of the page, because on a phone the page's own button sits
 * below the whole log and the fragments — out of sight, under this bar.
 */
export function NextRoundCountdown({
  seconds,
  heading,
  action,
}: {
  seconds: number;
  /** Overrides the default "next round is about to start" line. */
  heading?: string;
  action?: { label: string; onClick: () => void; disabled?: boolean };
}) {
  const t = useTranslations("NextRoundCountdown");

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-4">
      <div className="pointer-events-auto flex items-center gap-5 rounded-[10px] border-2 border-border bg-bg-secondary px-6 py-3 text-text-primary">
        <div role="status" aria-live="polite" className="text-center">
          <p className="text-sm font-extrabold text-text-secondary">{heading ?? t("heading")}</p>
          {/* aria-hidden: the ticking number would otherwise re-trigger the
              live-region announcement every second — the static heading above
              already tells screen-reader users what's happening once. */}
          <p aria-hidden="true" className="mt-1 font-display text-5xl text-text-primary">
            <span key={seconds} className="tick-drop">
              {seconds}
            </span>
          </p>
        </div>
        {action && (
          <button
            type="button"
            onClick={action.onClick}
            disabled={action.disabled}
            className="cursor-pointer rounded-[10px] border-[3px] border-accent bg-accent px-4 py-2 font-display text-lg uppercase tracking-[0.03em] text-ink disabled:cursor-not-allowed disabled:opacity-50"
          >
            {action.label}
          </button>
        )}
      </div>
    </div>
  );
}
