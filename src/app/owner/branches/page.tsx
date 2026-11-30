import { redirect } from "next/navigation";
import OwnerBranchesClient from "@/components/OwnerBranchesClient";
import { getValidSession } from "@/lib/auth/session";
import { fetchOwnerBranchesSnapshot } from "@/lib/owner/branches";

export const dynamic = "force-dynamic";

export default async function OwnerBranchesPage() {
  const valid = await getValidSession();
  if (!valid) {
    redirect("/login");
  }
  if (valid.role !== "owner") {
    redirect(
      valid.role === "branch_manager" ? "/owner/dashboard" : "/branch/register"
    );
  }

  const initialBranches = await fetchOwnerBranchesSnapshot();
  return <OwnerBranchesClient initialBranches={initialBranches} />;
}
