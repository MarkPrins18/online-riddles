import { SiteDocument } from "@/components/SiteDocument";
export { generateMetadata, viewport } from "@/components/SiteDocument";

// Next uses a fresh browser document when navigating to a different root
// layout. The third-party tag therefore never carries over into the game.
export default function MeasuredLayout({ children }: { children: React.ReactNode }) {
  return <SiteDocument allowAnalytics>{children}</SiteDocument>;
}
