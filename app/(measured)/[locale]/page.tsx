import { use } from "react";
import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { CreateRoomForm } from "@/components/lobby/CreateRoomForm";
import { SiteHeader } from "@/components/SiteHeader";
import { LocalizedLanguageSwitcher } from "@/components/LocalizedLanguageSwitcher";
import { isLocale } from "@/lib/i18n/locales";
import { TypingSpeechBubble } from "@/components/motion/TypingSpeechBubble";

// No title/description override — the root layout's default ("DetectiveNights"
// / the tagline) already fits the homepage; only the canonical needs to be
// locale-aware here (see CommunityPage's generateMetadata for why a plain
// relative path isn't enough once /nl exists as a separate URL).
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return {
    alternates: { canonical: locale === "nl" ? "/nl" : "/" },
  };
}

export default function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = use(params);
  if (isLocale(locale)) setRequestLocale(locale);
  const t = useTranslations("HomePage");

  const steps = [
    { title: t("step1Title"), body: t("step1Body") },
    { title: t("step2Title"), body: t("step2Body") },
    { title: t("step3Title"), body: t("step3Body") },
  ];

  return (
    <main id="main-content" className="flex flex-1 flex-col px-6 pb-14">
      <div className="mx-auto w-full max-w-[1180px]">
        <SiteHeader languageSwitcher={<LocalizedLanguageSwitcher pathname="/" />} />

        {/* Paperback cover: the one big yellow surface on the page. */}
        <section className="relative flex flex-wrap items-end gap-8 overflow-hidden rounded-md border-2 border-border bg-bg-secondary px-6 pt-12 text-text-primary sm:px-11">
          <div className="relative flex min-w-0 flex-[1_1_480px] flex-col gap-[22px] pb-11">
            <p className="self-start rounded border-2 border-border px-3 py-1 text-sm font-extrabold text-text-secondary">
              {t("badge")}
            </p>
            <h1 className="whitespace-pre-line font-display text-[64px] uppercase leading-[0.9] tracking-[0.005em] sm:text-[104px]">
              {t("heading")}
            </h1>
            <p className="max-w-[28em] text-xl font-medium leading-normal text-text-primary/85">{t("lead")}</p>
            <CreateRoomForm />
          </div>
          <div className="relative hidden min-h-[420px] min-w-0 flex-[1_1_360px] items-center justify-center self-stretch pb-11 pt-6 lg:flex">
            {/* The two classic detective props, big and tilted: a fedora
                (red band) and a magnifying glass. No figure — a person built
                from simple shapes reads as clumsy. The speech bubble is
                anchored to the drawing's top edge, so it never covers it. */}
            <div className="relative w-full max-w-[440px]">
              <svg aria-hidden="true" viewBox="0 0 400 400" className="block h-auto w-full max-w-[440px]">
                <defs>
                  <clipPath id="lens-clip">
                    <circle cx="290" cy="270" r="46" />
                  </clipPath>
                </defs>
                {/* Ground shadow: shrinks as the props rise (float-shadow). */}
                <ellipse className="float-shadow" cx="215" cy="384" rx="120" ry="9" fill="#000" />
                {/* The outer <g> carries the CSS float; the inner one keeps
                    the static tilt — a CSS transform would replace the SVG
                    transform attribute if they were on the same element. */}
                <g className="float-hat">
                  <g transform="rotate(-8 200 200)">
                    <path
                      d="M120 210 L134 120 Q142 94 180 98 Q200 112 220 98 Q258 94 266 120 L280 210 Z"
                      fill="var(--text-primary)"
                    />
                    <path d="M126 172 L274 172 L278 200 L122 200 Z" fill="var(--bg-primary)" />
                    <ellipse cx="200" cy="212" rx="150" ry="26" fill="var(--text-primary)" />
                  </g>
                </g>
                <g className="float-glass">
                  <g transform="rotate(35 290 300)">
                    <circle cx="290" cy="270" r="46" fill="rgba(243, 233, 210, 0.08)" />
                    <g clipPath="url(#lens-clip)">
                      <rect className="lens-glint" x="272" y="210" width="22" height="120" fill="rgba(243, 233, 210, 0.35)" />
                    </g>
                    <circle cx="290" cy="270" r="54" fill="none" stroke="var(--text-primary)" strokeWidth="16" />
                    <rect x="280" y="324" width="20" height="74" rx="8" fill="var(--text-primary)" />
                  </g>
                </g>
              </svg>
              <div className="absolute left-0 top-[8%] max-w-[258px] -translate-y-1/2">
                <TypingSpeechBubble
                  quote={t("exampleQuote")}
                  examples={t.raw("exampleQuestions")}
                  yesLabel={t("exampleAnswerYes")}
                  noLabel={t("exampleAnswerNo")}
                  className="w-[258px] rounded-[18px] border-2 border-border bg-bg-primary px-4 py-3 text-base font-bold text-text-primary [animation:rise-in_500ms_600ms_cubic-bezier(0.16,1,0.3,1)_both]"
                />
              </div>
            </div>
          </div>
        </section>

        <section className="stagger-in mt-10 grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-5">
          {steps.map((step) => (
            <div key={step.title} className="pinned-hover rounded-[10px] border-2 border-border bg-bg-secondary px-5 py-[18px]">
              <h2 className="font-display text-[22px] uppercase text-text-primary">{step.title}</h2>
              <p className="mt-1.5 text-base leading-normal text-[#cfc7b5]">{step.body}</p>
            </div>
          ))}
        </section>
      </div>
    </main>
  );
}
