import { createAdminClient } from "@/lib/supabase/admin";
import type { PublicBranch } from "@/lib/auth/session";
import type {
  AuthorizedDevice,
  BranchCode,
  DeviceSession,
} from "@/types/database";

const BRANCH_ORDER: Record<BranchCode, number> = {
  "Bong@29": 0,
  OWNER: 0,
  DEV: 1,
  GENSAN: 2,
  MALUNGON: 3,
};

export type DeviceSessionAccountRole = "owner" | "branch_manager" | "encoder";

export interface EnrichedDeviceSession extends DeviceSession {
  account_role: DeviceSessionAccountRole;
  staff_full_name: string | null;
  staff_username: string | null;
  staff_is_active: boolean | null;
}

export async function fetchOwnerDevicesSnapshot() {
  const supabase = createAdminClient();

  const [branchesRes, devicesRes, sessionsRes, staffRes] = await Promise.all([
    supabase
      .from("branches")
      .select(
        "id, branch_code, branch_name, role, is_dev, allow_mobile_login, require_device_approval, max_devices, created_at"
      ),
    supabase
      .from("authorized_devices")
      .select("*")
      .order("created_at", { ascending: false }),
    supabase
      .from("device_sessions")
      .select("*")
      .eq("is_active", true)
      .is("revoked_at", null)
      .order("last_seen_at", { ascending: false }),
    supabase
      .from("branch_users")
      .select("id, branch_id, full_name, username, role, is_active"),
  ]);

  if (branchesRes.error) {
    throw new Error(branchesRes.error.message);
  }
  if (devicesRes.error) {
    throw new Error(devicesRes.error.message);
  }
  if (sessionsRes.error) {
    throw new Error(sessionsRes.error.message);
  }
  if (staffRes.error && staffRes.error.code !== "42501") {
    throw new Error(staffRes.error.message);
  }

  const branches = ([...(branchesRes.data ?? [])] as PublicBranch[]).sort(
    (a, b) =>
      (BRANCH_ORDER[a.branch_code] ?? 99) -
      (BRANCH_ORDER[b.branch_code] ?? 99)
  );
  const branchById = new Map(branches.map((b) => [b.id, b]));
  const staffById = new Map(
    (staffRes.data ?? []).map((u) => [u.id, u])
  );

  const enrichedSessions: EnrichedDeviceSession[] = (
    (sessionsRes.data ?? []) as DeviceSession[]
  ).map((s) => {
    const branch = branchById.get(s.branch_id);
    const staff = s.branch_user_id ? staffById.get(s.branch_user_id) : null;
    const accountRole: DeviceSessionAccountRole =
      branch?.role === "owner"
        ? "owner"
        : staff?.role === "branch_manager"
          ? "branch_manager"
          : "encoder";

    return {
      ...s,
      account_role: accountRole,
      staff_full_name: staff?.full_name ?? null,
      staff_username: staff?.username ?? null,
      staff_is_active: staff ? Boolean(staff.is_active) : null,
    };
  });

  const branchManagerSessions = enrichedSessions.filter(
    (s) => s.account_role === "branch_manager"
  );
  const branchEncoderSessions = enrichedSessions.filter(
    (s) => s.account_role !== "branch_manager"
  );

  return {
    branches,
    devices: (devicesRes.data ?? []) as AuthorizedDevice[],
    activeSessions: enrichedSessions,
    branchManagerSessions,
    branchEncoderSessions,
  };
}
