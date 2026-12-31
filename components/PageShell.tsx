import type { ReactNode } from "react";
import { LocalizedLanguageSwitcher } from "@/components/LocalizedLanguageSwitcher";
import { SiteHeader } from "@/components/SiteHeader";

/** Header, margins and landmark for every page under app/[locale]. */
export function PageShell({ pathname, children }: { pathname: string; children: ReactNode }) {
  return (
    <main id="main-content" className="flex flex-1 flex-col px-5 sm:px-6">
      <div className="mx-auto w-full max-w-[1180px]">
        <SiteHeader languageSwitcher={<LocalizedLanguageSwitcher pathname={pathname} />} />
        {children}
      </div>
    </main>
  );
}
