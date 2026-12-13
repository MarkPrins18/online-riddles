import { SiteDocument } from "@/components/SiteDocument";
export { generateMetadata, viewport } from "@/components/SiteDocument";

export default function UnmeasuredLayout({ children }: { children: React.ReactNode }) {
  return <SiteDocument>{children}</SiteDocument>;
}
