import { Footer } from "@/components/site/footer";
import { SiteFrame } from "@/components/site/frame";
import { NotFoundContent } from "@/components/site/not-found-content";

/** Unmatched addresses get the same navbar and footer as the rest of the site. */
export default function NotFound() {
  return (
    <SiteFrame footer={guest => <Footer guest={guest} />}>
      <NotFoundContent />
    </SiteFrame>
  );
}
