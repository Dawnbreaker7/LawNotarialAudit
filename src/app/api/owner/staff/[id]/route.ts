import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashPassword } from "@/lib/auth/crypto";
import { requireApprovedOwnerApi } from "@/lib/owner/auth";
import { getBranchDisplayName } from "@/lib/auth/session";
import type {
  BranchCode,
  OperatingBranchCode,
  StaffAccountRole,
} from "@/types/database";

export const preferredRegion = "sin1";

const STAFF_SAFE_SELECT =
  "id, branch_id, full_name, username, role, is_active, created_at, revoked_at";
const STAFF_USERNAME_REGEX = /^[A-Za-z0-9._-]{3,32}$/;

function escapeIlikeLiteral(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

function resolveBranchLabel(
  branchRow:
    | { branch_code: BranchCode; branch_name: string }
    | null
    | undefined,
  fallbackCode: OperatingBranchCode
): string {
  if (branchRow) return getBranchDisplayName(branchRow);
  return fallbackCode === "MALUNGON" ? "Malungon Branch" : "GenSan Branch";
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireApprovedOwnerApi();
    if (auth.error) return auth.error;

    const { id } = await context.params;
    if (!id) {
      return NextResponse.json(
        { error: "Staff account ID is required." },
        { status: 400 }
      );
    }

    const body = (await request.json().catch(() => null)) as {
      action?: unknown;
      newPassword?: unknown;
      full_name?: unknown;
      username?: unknown;
      role?: unknown;
      branch_id?: unknown;
      password?: unknown;
    } | null;

    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Invalid request payload." },
        { status: 400 }
      );
    }

    const hasExplicitAction = typeof body.action === "string";
    const action = hasExplicitAction ? String(body.action).trim() : "update";
    if (
      action !== "update" &&
      action !== "revoke" &&
      action !== "restore" &&
      action !== "reset_password"
    ) {
      return NextResponse.json(
        {
          error:
            "Action must be 'update', 'revoke', 'restore', or 'reset_password'.",
        },
        { status: 400 }
      );
    }

    const supabase = createAdminClient();
    const { data: existing, error: fetchError } = await supabase
      .from("branch_users")
      .select(STAFF_SAFE_SELECT)
      .eq("id", id)
      .maybeSingle();

    if (fetchError) {
      throw new Error(fetchError.message);
    }
    if (!existing) {
      return NextResponse.json(
        { error: "Staff account not found." },
        { status: 404 }
      );
    }

    if (action === "update") {
      const fullName =
        typeof body.full_name === "string" ? body.full_name.trim() : "";
      const username =
        typeof body.username === "string" ? body.username.trim() : "";
      const rawRole = body.role;
      const branchId =
        typeof body.branch_id === "string" ? body.branch_id.trim() : "";
      const rawPassword =
        typeof body.password === "string" ? body.password : "";
      const hasNewPassword = rawPassword.length > 0;

      if (!fullName || fullName.length > 100) {
        return NextResponse.json(
          { error: "Staff name / label is required (max 100 characters)." },
          { status: 400 }
        );
      }

      if (!STAFF_USERNAME_REGEX.test(username)) {
        return NextResponse.json(
          {
            error:
              "Username must be 3–32 characters and use only letters, numbers, underscores, dots, or hyphens.",
          },
          { status: 400 }
        );
      }

      if (rawRole !== "encoder" && rawRole !== "branch_manager") {
        return NextResponse.json(
          { error: "Account role must be 'encoder' or 'branch_manager'." },
          { status: 400 }
        );
      }
      const staffRole: StaffAccountRole = rawRole;

      if (!branchId) {
        return NextResponse.json(
          { error: "Assigned branch is required." },
          { status: 400 }
        );
      }

      if (hasNewPassword && rawPassword.length < 6) {
        return NextResponse.json(
          { error: "Password must be at least 6 characters long." },
          { status: 400 }
        );
      }

      const escapedIlike = escapeIlikeLiteral(username);
      const [
        { data: targetBranch, error: branchErr },
        { data: branchConflicts, error: branchConflictErr },
        { data: staffConflicts, error: staffConflictErr },
      ] = await Promise.all([
        supabase
          .from("branches")
          .select("id, branch_code, branch_name, role, is_dev")
          .eq("id", branchId)
          .maybeSingle(),
        supabase
          .from("branches")
          .select("id")
          .ilike("branch_code", escapedIlike)
          .limit(1),
        supabase
          .from("branch_users")
          .select("id")
          .ilike("username", escapedIlike)
          .neq("id", id)
          .limit(1),
      ]);

      if (branchErr) throw new Error(branchErr.message);
      if (branchConflictErr) throw new Error(branchConflictErr.message);
      if (staffConflictErr) throw new Error(staffConflictErr.message);

      if (
        !targetBranch ||
        targetBranch.role !== "branch" ||
        targetBranch.is_dev
      ) {
        return NextResponse.json(
          { error: "Selected branch is not valid for staff accounts." },
          { status: 400 }
        );
      }

      if (
        (branchConflicts?.length ?? 0) > 0 ||
        (staffConflicts?.length ?? 0) > 0
      ) {
        return NextResponse.json(
          { error: "That username is already in use by another account." },
          { status: 409 }
        );
      }

      const updateFields: {
        full_name: string;
        username: string;
        role: StaffAccountRole;
        branch_id: string;
        password_hash?: string;
      } = {
        full_name: fullName,
        username,
        role: staffRole,
        branch_id: targetBranch.id,
      };

      if (hasNewPassword) {
        updateFields.password_hash = await hashPassword(rawPassword);
      }

      const { data: updated, error: updateError } = await supabase
        .from("branch_users")
        .update(updateFields)
        .eq("id", id)
        .select(STAFF_SAFE_SELECT)
        .single();

      if (updateError) {
        if (updateError.code === "23505") {
          return NextResponse.json(
            { error: "That username is already in use by another account." },
            { status: 409 }
          );
        }
        throw new Error(updateError.message);
      }
      if (!updated) {
        throw new Error("Failed to update staff account.");
      }

      const existingRole: StaffAccountRole =
        existing.role === "branch_manager" ? "branch_manager" : "encoder";
      const credentialsOrScopeChanged =
        updated.username !== existing.username ||
        hasNewPassword ||
        staffRole !== existingRole ||
        updated.branch_id !== existing.branch_id;

      if (credentialsOrScopeChanged) {
        await supabase
          .from("device_sessions")
          .update({
            is_active: false,
            revoked_at: new Date().toISOString(),
            revoked_by: auth.valid.branch.branch_code,
          })
          .eq("branch_user_id", id)
          .eq("is_active", true)
          .is("revoked_at", null);
      }

      const targetBranchCode =
        targetBranch.branch_code as OperatingBranchCode;
      const targetBranchName = resolveBranchLabel(
        targetBranch,
        targetBranchCode
      );

      await supabase.from("audit_logs").insert({
        branch_id: targetBranch.id,
        session_id: auth.valid.session.id,
        action: "STAFF_ACCOUNT_UPDATED",
        target_id: id,
        old_data: {
          branch_id: existing.branch_id,
          full_name: existing.full_name,
          username: existing.username,
          role: existingRole,
        },
        new_data: {
          branch_id: updated.branch_id,
          branch_code: targetBranchCode,
          branch_name: targetBranchName,
          full_name: updated.full_name,
          username: updated.username,
          role: staffRole,
          password_changed: hasNewPassword,
          sessions_revoked: credentialsOrScopeChanged,
          updated_by: auth.valid.branch.branch_code,
        },
      });

      return NextResponse.json({
        staff: {
          id: updated.id,
          branch_id: updated.branch_id,
          branch_code: targetBranchCode,
          branch_name: targetBranchName,
          full_name: updated.full_name,
          username: updated.username,
          role: staffRole,
          is_active: Boolean(updated.is_active),
          created_at: updated.created_at,
          revoked_at: updated.revoked_at ?? null,
        },
      });
    }

    const { data: branchRow } = await supabase
      .from("branches")
      .select("id, branch_code, branch_name")
      .eq("id", existing.branch_id)
      .maybeSingle();

    const branchCode = (branchRow?.branch_code ?? "GENSAN") as OperatingBranchCode;
    const branchName = resolveBranchLabel(branchRow, branchCode);

    if (action === "revoke") {
      const revokedAt = new Date().toISOString();
      const { data: updated, error: updateError } = await supabase
        .from("branch_users")
        .update({
          is_active: false,
          revoked_at: revokedAt,
        })
        .eq("id", id)
        .select(STAFF_SAFE_SELECT)
        .single();

      if (updateError || !updated) {
        throw new Error(updateError?.message ?? "Failed to revoke access.");
      }

      // Immediately kill all active sessions for this staff user.
      await supabase
        .from("device_sessions")
        .delete()
        .eq("branch_user_id", id);

      await supabase.from("audit_logs").insert({
        branch_id: existing.branch_id,
        session_id: auth.valid.session.id,
        action: "STAFF_ACCESS_REVOKED",
        target_id: id,
        old_data: {
          is_active: existing.is_active,
          revoked_at: existing.revoked_at,
        },
        new_data: {
          branch_code: branchCode,
          branch_name: branchName,
          full_name: updated.full_name,
          username: updated.username,
          is_active: false,
          revoked_at: revokedAt,
          revoked_by: auth.valid.branch.branch_code,
        },
      });

      return NextResponse.json({
        staff: {
          ...updated,
          branch_code: branchCode,
          branch_name: branchName,
        },
      });
    }

    if (action === "restore") {
      const { data: updated, error: updateError } = await supabase
        .from("branch_users")
        .update({
          is_active: true,
          revoked_at: null,
        })
        .eq("id", id)
        .select(STAFF_SAFE_SELECT)
        .single();

      if (updateError || !updated) {
        throw new Error(updateError?.message ?? "Failed to restore access.");
      }

      await supabase.from("audit_logs").insert({
        branch_id: existing.branch_id,
        session_id: auth.valid.session.id,
        action: "STAFF_ACCESS_RESTORED",
        target_id: id,
        old_data: {
          is_active: existing.is_active,
          revoked_at: existing.revoked_at,
        },
        new_data: {
          branch_code: branchCode,
          branch_name: branchName,
          full_name: updated.full_name,
          username: updated.username,
          is_active: true,
          restored_by: auth.valid.branch.branch_code,
        },
      });

      return NextResponse.json({
        staff: {
          ...updated,
          branch_code: branchCode,
          branch_name: branchName,
        },
      });
    }

    // action === "reset_password"
    const newPassword =
      typeof body?.newPassword === "string" ? body.newPassword : "";
    if (newPassword.length < 6) {
      return NextResponse.json(
        { error: "New password must be at least 6 characters long." },
        { status: 400 }
      );
    }

    const passwordHash = await hashPassword(newPassword);
    const { data: updated, error: updateError } = await supabase
      .from("branch_users")
      .update({ password_hash: passwordHash })
      .eq("id", id)
      .select(STAFF_SAFE_SELECT)
      .single();

    if (updateError || !updated) {
      throw new Error(updateError?.message ?? "Failed to reset password.");
    }

    // Force staff user to sign in again with the newly assigned password.
    await supabase
      .from("device_sessions")
      .delete()
      .eq("branch_user_id", id);

    await supabase.from("audit_logs").insert({
      branch_id: existing.branch_id,
      session_id: auth.valid.session.id,
      action: "STAFF_PASSWORD_RESET",
      target_id: id,
      old_data: null,
      new_data: {
        branch_code: branchCode,
        branch_name: branchName,
        full_name: updated.full_name,
        username: updated.username,
        reset_by: auth.valid.branch.branch_code,
      },
    });

    return NextResponse.json({
      staff: {
        ...updated,
        branch_code: branchCode,
        branch_name: branchName,
      },
    });
  } catch (err) {
    console.error("PATCH /api/owner/staff/[id] failed:", err);
    return NextResponse.json(
      { error: "Failed to update branch staff account." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireApprovedOwnerApi();
    if (auth.error) return auth.error;

    const { id } = await context.params;
    if (!id) {
      return NextResponse.json(
        { error: "Staff account ID is required." },
        { status: 400 }
      );
    }

    const supabase = createAdminClient();
    const { data: existing, error: fetchError } = await supabase
      .from("branch_users")
      .select(STAFF_SAFE_SELECT)
      .eq("id", id)
      .maybeSingle();

    if (fetchError) {
      throw new Error(fetchError.message);
    }
    if (!existing) {
      return NextResponse.json(
        { error: "Staff account not found." },
        { status: 404 }
      );
    }

    await supabase
      .from("device_sessions")
      .delete()
      .eq("branch_user_id", id);

    const { error: deleteError } = await supabase
      .from("branch_users")
      .delete()
      .eq("id", id);

    if (deleteError) {
      throw new Error(deleteError.message);
    }

    await supabase.from("audit_logs").insert({
      branch_id: existing.branch_id,
      session_id: auth.valid.session.id,
      action: "STAFF_ACCOUNT_DELETED",
      target_id: id,
      old_data: {
        full_name: existing.full_name,
        username: existing.username,
        is_active: existing.is_active,
        revoked_at: existing.revoked_at,
      },
      new_data: {
        deleted_by: auth.valid.branch.branch_code,
      },
    });

    return NextResponse.json({ deletedId: id });
  } catch (err) {
    console.error("DELETE /api/owner/staff/[id] failed:", err);
    return NextResponse.json(
      { error: "Failed to delete branch staff account." },
      { status: 500 }
    );
  }
}
