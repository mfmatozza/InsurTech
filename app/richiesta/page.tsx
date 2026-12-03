import Link from "next/link";
import { QuoteWizard } from "./wizard";

export default function QuotePage() {
  return (
    <>
      <header className="site-header">
        <div className="shell header-inner">
          <Link href="/" className="wordmark">InsurTech</Link>
        </div>
      </header>
      <main>
        <QuoteWizard lookupEnabled={Boolean(process.env.OPENAPI_COMPANY_TOKEN?.trim())} />
      </main>
    </>
  );
}
