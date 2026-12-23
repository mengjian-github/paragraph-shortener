import contentJson from "@/content/privacy.json";
import LegalPage from "./LegalPage";

export default function PrivacyPage() {
  return <LegalPage content={contentJson as never} />;
}
