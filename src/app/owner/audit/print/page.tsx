import { redirect } from "next/navigation";
import OwnerPrintClient from "@/components/OwnerPrintClient";
import { getValidSession } from "@/lib/auth/session";
import { queryOwnerAuditData } from "@/lib/owner/audit";

export const dynamic = "force-dynamic";

interface OwnerAuditPrintPageProps {
  searchParams: Promise<{ branch_code?: string; book_id?: string }>;
}

export default async function OwnerAuditPrintPage({
  searchParams,
}: OwnerAuditPrintPageProps) {
  const valid = await getValidSession({ touchLastSeen: false });
  if (!valid) {
    redirect("/login");
  }
  if (valid.role !== "owner") {
    redirect(
      valid.role === "branch_manager" ? "/owner/dashboard" : "/branch/register"
    );
  }

  const params = await searchParams;
  const initialBranchCode =
    params.branch_code === "MALUNGON" ? "MALUNGON" : "GENSAN";

  const auditData = await queryOwnerAuditData({ page_size: "all" });

  return (
    <OwnerPrintClient
      books={auditData.books}
      entries={auditData.entries}
      initialBranchCode={initialBranchCode}
      initialBookId={params.book_id}
    />
  );
}
