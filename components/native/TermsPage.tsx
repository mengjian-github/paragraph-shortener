import contentJson from "@/content/terms.json";
import LegalPage from "./LegalPage";

export default function TermsPage() {
  return <LegalPage content={contentJson as never} />;
}
