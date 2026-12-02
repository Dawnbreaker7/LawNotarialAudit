import { NextResponse } from "next/server";
import { isSessionApproved, getValidSession } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";

const BUCKET_NAME = "notarial-attachments";
const SIGNED_URL_EXPIRES_IN_SECONDS = 900; // 15 minutes

export const preferredRegion = "sin1";

function sanitizeDownloadFilename(
  rawName: unknown,
  storagePath: string
): string {
  const fromBody =
    typeof rawName === "string" ? rawName.split(/[\\/]/).pop()?.trim() : "";
  const fromPath = storagePath.split("/").pop()?.trim() ?? "";
  const chosen = fromBody || fromPath || "attachment";
  return chosen.replace(/[\r\n"]/g, "").slice(0, 180) || "attachment";
}

export async function POST(request: Request) {
  try {
    const valid = await getValidSession({ touchLastSeen: true });

    if (!valid) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    if (!isSessionApproved(valid)) {
      return NextResponse.json(
        { error: "Device approval is required to view attachments." },
        { status: 403 }
      );
    }

    if (valid.branch.role !== "owner" && valid.branch.role !== "branch") {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }

    const body = (await request.json().catch(() => null)) as {
      path?: unknown;
      download?: unknown;
      fileName?: unknown;
      name?: unknown;
    } | null;

    const path = typeof body?.path === "string" ? body.path.trim() : "";

    if (
      !path ||
      path.includes("..") ||
      path.includes("\\") ||
      path.startsWith("/")
    ) {
      return NextResponse.json(
        { error: "Invalid attachment path." },
        { status: 400 }
      );
    }

    if (valid.role !== "owner") {
      const isSharedBranchEncoder =
        valid.role === "branch" &&
        (valid.branch.branch_code === "GENSAN" ||
          valid.branch.branch_code === "MALUNGON");
      const allowedPrefixes = isSharedBranchEncoder
        ? ["GENSAN/", "MALUNGON/"]
        : [`${valid.branch.branch_code}/`];
      if (!allowedPrefixes.some((prefix) => path.startsWith(prefix))) {
        return NextResponse.json(
          { error: "Access denied to attachment from another branch." },
          { status: 403 }
        );
      }
    }

    const downloadName = sanitizeDownloadFilename(
      body?.fileName ?? body?.name,
      path
    );
    const downloadOnly = body?.download === true;
    const supabase = createAdminClient();

    if (downloadOnly) {
      const { data, error } = await supabase.storage
        .from(BUCKET_NAME)
        .createSignedUrl(path, SIGNED_URL_EXPIRES_IN_SECONDS, {
          download: downloadName,
        });

      if (error || !data?.signedUrl) {
        return NextResponse.json(
          {
            error:
              error?.message ?? "Unable to generate signed download URL.",
          },
          { status: 404 }
        );
      }

      return NextResponse.json({
        url: data.signedUrl,
        downloadUrl: data.signedUrl,
      });
    }

    const [previewRes, downloadRes] = await Promise.all([
      supabase.storage
        .from(BUCKET_NAME)
        .createSignedUrl(path, SIGNED_URL_EXPIRES_IN_SECONDS),
      supabase.storage
        .from(BUCKET_NAME)
        .createSignedUrl(path, SIGNED_URL_EXPIRES_IN_SECONDS, {
          download: downloadName,
        }),
    ]);

    if (previewRes.error || !previewRes.data?.signedUrl) {
      return NextResponse.json(
        {
          error:
            previewRes.error?.message ??
            "Unable to generate signed attachment URL.",
        },
        { status: 404 }
      );
    }

    return NextResponse.json({
      url: previewRes.data.signedUrl,
      downloadUrl: downloadRes.data?.signedUrl ?? previewRes.data.signedUrl,
    });
  } catch (error) {
    console.error("Signed URL error:", error);
    return NextResponse.json(
      { error: "Unable to load attachment." },
      { status: 500 }
    );
  }
}
