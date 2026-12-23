import contentJson from "@/content/cookies.json";
import LegalPage from "./LegalPage";

export default function CookiesPage() {
  return <LegalPage content={contentJson as never} />;
}
