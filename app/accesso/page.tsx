import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AccountForm } from "../account-form";
import { getCurrentUser } from "../auth";

export const metadata: Metadata = { title: "Accedi — InsurTech" };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ reimposta?: string }> }) {
  const { reimposta } = await searchParams;
  if (!reimposta && await getCurrentUser().catch(() => null)) redirect("/assistente");

  return (
    <>
      <header className="site-header">
        <div className="shell header-inner">
          <Link href="/" className="wordmark">InsurTech</Link>
        </div>
      </header>
      <main>
        <div className="quote-wizard">
          <h1>{reimposta ? "Nuova password" : "Accedi"}</h1>
          <AccountForm initialMode="login" resetToken={typeof reimposta === "string" ? reimposta : undefined} />
        </div>
      </main>
    </>
  );
}
