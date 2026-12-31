"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { countMoment, type Moment } from "@/lib/supabase/caseFlow";
import { Button } from "@/components/ui/Button";

/**
 * Hands a message plus link to whatever the phone offers (WhatsApp, Discord,
 * mail...), and copies it where there's no share sheet. The link goes inside
 * the text as well: several apps drop a separate `url`.
 */
export function ShareButton({
  text,
  url,
  label,
  moment,
  variant = "secondary",
  className = "",
}: {
  text: string;
  url: string;
  label: string;
  moment: Moment;
  variant?: "primary" | "secondary" | "ghost";
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const t = useTranslations("Share");

  async function handleShare() {
    const message = `${text}\n${url}`;
    setFailed(false);
    if (navigator.share) {
      try {
        await navigator.share({ text: message });
        countMoment(createClient(), moment);
        return;
      } catch (error) {
        // Closing the share sheet is a choice, not a failure.
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      countMoment(createClient(), moment);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setFailed(true);
    }
  }

  return (
    <span className={`inline-flex flex-col gap-1 ${className}`}>
      <Button type="button" variant={variant} className="w-full" onClick={handleShare}>
        <span aria-live="polite">{copied ? t("copied") : label}</span>
      </Button>
      {failed && (
        <span className="select-all break-all text-sm text-text-secondary">
          {text} {url}
        </span>
      )}
    </span>
  );
}
