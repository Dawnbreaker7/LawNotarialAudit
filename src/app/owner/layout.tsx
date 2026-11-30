import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import OwnerNav from "@/components/OwnerNav";
import {
  OwnerSessionProvider,
  type OwnerSessionInfo,
} from "@/components/OwnerSessionContext";
import SessionWatcher from "@/components/SessionWatcher";
import { getBranchDisplayName, getValidSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function OwnerLayout({
  children,
}: {
  children: ReactNode;
}) {
  const valid = await getValidSession();
  if (!valid) {
    redirect("/login");
  }
  if (valid.role !== "owner" && valid.role !== "branch_manager") {
    redirect("/branch/register");
  }

  const branchName = getBranchDisplayName(valid.branch);
  const sessionInfo: OwnerSessionInfo = {
    role: valid.role,
    branch_id: valid.branch.id,
    branch_code: valid.branch.branch_code,
    branch_name: branchName,
    staff_name: valid.staff_name,
    is_dev: valid.is_dev,
  };

  return (
    <OwnerSessionProvider value={sessionInfo}>
      <div className="min-h-screen overflow-x-hidden bg-[#F7F4EE] print:min-h-0 print:bg-white">
        <SessionWatcher
          sessionId={valid.session.id}
          deviceId={valid.device?.id ?? null}
          isApproved={Boolean(
            valid.role === "owner" || valid.device?.is_approved
          )}
        />
        <OwnerNav
          role={valid.role}
          branchName={branchName}
          staffName={valid.staff_name}
          deviceLabel={
            valid.device?.device_label ??
            (valid.is_dev ? "DEV Sandbox Session" : "Owner Session")
          }
          isDev={valid.is_dev}
        />
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 print:max-w-none print:p-0">
          {children}
        </main>
      </div>
    </OwnerSessionProvider>
  );
}
