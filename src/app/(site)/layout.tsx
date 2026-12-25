import { Footer } from "@/components/site/footer";
import { SiteFrame } from "@/components/site/frame";

// Every page reads the session cookie and the database on request.
export const dynamic = "force-dynamic";

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return <SiteFrame footer={guest => <Footer guest={guest} />}>{children}</SiteFrame>;
}
