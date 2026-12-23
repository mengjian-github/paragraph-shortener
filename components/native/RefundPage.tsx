import contentJson from "@/content/refund.json";
import LegalPage from "./LegalPage";

export default function RefundPage() {
  return <LegalPage content={contentJson as never} />;
}
