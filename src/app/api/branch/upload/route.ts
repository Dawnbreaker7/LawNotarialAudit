import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { canAccessBranchPortal, getValidSession } from "@/lib/auth/session";
import { getActiveBranchBook } from "@/lib/branch/register";
import { buildAuditAttachmentTarget } from "@/lib/storage/naming";
import { createAdminClient } from "@/lib/supabase/admin";
import type { EntryAttachment } from "@/types/database";

const BUCKET_NAME = "notarial-attachments";
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB

export const preferredRegion = "sin1";
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

function readFormString(formData: FormData, ...keys: string[]): string {
  for (const key of keys) {
    const val = formData.get(key);
    if (typeof val === "string" && val.trim() !== "") {
      return val.trim();
    }
  }
  return "";
}

function isDuplicateStorageError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("already exists") ||
    lower.includes("duplicate") ||
    lower.includes("409")
  );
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

    if (!canAccessBranchPortal(valid)) {
      return NextResponse.json(
        {
          error:
            "Only approved branches or DEV sandbox sessions can upload entry attachments.",
        },
        { status: 403 }
      );
    }

    const activeBook = await getActiveBranchBook(valid.branch.id);
    if (!activeBook) {
      return NextResponse.json(
        { error: "No active notarial book found for this branch." },
        { status: 400 }
      );
    }

    const formData = await request.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json(
        { error: "Invalid multipart form data." },
        { status: 400 }
      );
    }

    const rawEntryNumber = readFormString(
      formData,
      "entryNumber",
      "entry_number"
    );
    const entryNumber = Number(rawEntryNumber);
    if (
      !Number.isFinite(entryNumber) ||
      !Number.isInteger(entryNumber) ||
      entryNumber < 1
    ) {
      return NextResponse.json(
        { error: "A valid positive entry_number is required for upload." },
        { status: 400 }
      );
    }

    const rawBookNo = readFormString(formData, "bookNo", "book_no");
    const bookNo = rawBookNo || String(activeBook.book_no);
    const personName = readFormString(formData, "personName", "person_name");
    const documentTitle = readFormString(
      formData,
      "documentTitle",
      "document_title"
    );
    const singleFileLabel = readFormString(formData, "fileLabel", "file_label");
    const fileLabelEntries = formData
      .getAll("file_labels")
      .map((val) => (typeof val === "string" ? val.trim() : ""));

    const rawFiles = [
      ...formData.getAll("files"),
      ...formData.getAll("file"),
    ].filter((item): item is File => item instanceof File);

    if (rawFiles.length === 0) {
      return NextResponse.json(
        { error: "Please attach at least one file." },
        { status: 400 }
      );
    }

    for (const file of rawFiles) {
      if (!ALLOWED_MIME_TYPES.has(file.type)) {
        return NextResponse.json(
          {
            error: `Unsupported file type for "${file.name}". Allowed formats: JPG, PNG, WebP, or PDF.`,
          },
          { status: 400 }
        );
      }
      if (file.size <= 0 || file.size > MAX_FILE_SIZE_BYTES) {
        return NextResponse.json(
          {
            error: `File "${file.name}" must be between 1 byte and 10 MB.`,
          },
          { status: 400 }
        );
      }
    }

    const supabase = createAdminClient();
    const uploadedAttachments: EntryAttachment[] = [];
    const uploadedPaths: string[] = [];
    const batchUsedPaths = new Set<string>();

    for (let index = 0; index < rawFiles.length; index += 1) {
      const file = rawFiles[index];
      const attachmentId = crypto.randomUUID();
      const uploadedAtDate = new Date();
      const uploadedAtIso = uploadedAtDate.toISOString();
      const resolvedFileLabel =
        fileLabelEntries[index] || singleFileLabel || "";

      const arrayBuffer = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);

      let uniqueCounter = 1;
      let target = buildAuditAttachmentTarget({
        branchCode: valid.branch.branch_code,
        bookNo,
        entryNumber,
        personName,
        documentTitle,
        fileLabel: resolvedFileLabel || null,
        originalFilename: file.name,
        mimeType: file.type,
        uploadedAt: uploadedAtDate,
      });

      while (batchUsedPaths.has(target.storagePath)) {
        uniqueCounter += 1;
        target = buildAuditAttachmentTarget({
          branchCode: valid.branch.branch_code,
          bookNo,
          entryNumber,
          personName,
          documentTitle,
          fileLabel: resolvedFileLabel || null,
          originalFilename: file.name,
          mimeType: file.type,
          uploadedAt: uploadedAtDate,
          uniqueSuffix: String(uniqueCounter),
        });
      }

      let { error: uploadError } = await supabase.storage
        .from(BUCKET_NAME)
        .upload(target.storagePath, buffer, {
          contentType: file.type,
          upsert: false,
        });

      if (uploadError && isDuplicateStorageError(uploadError.message)) {
        const randomHex = crypto.randomBytes(2).toString("hex");
        target = buildAuditAttachmentTarget({
          branchCode: valid.branch.branch_code,
          bookNo,
          entryNumber,
          personName,
          documentTitle,
          fileLabel: resolvedFileLabel || null,
          originalFilename: file.name,
          mimeType: file.type,
          uploadedAt: uploadedAtDate,
          uniqueSuffix: randomHex,
        });
        const retryResult = await supabase.storage
          .from(BUCKET_NAME)
          .upload(target.storagePath, buffer, {
            contentType: file.type,
            upsert: false,
          });
        uploadError = retryResult.error;
      }

      if (uploadError) {
        if (uploadedPaths.length > 0) {
          await supabase.storage.from(BUCKET_NAME).remove(uploadedPaths);
        }
        return NextResponse.json(
          {
            error: `Failed to upload "${file.name}": ${uploadError.message}`,
          },
          { status: 500 }
        );
      }

      batchUsedPaths.add(target.storagePath);
      uploadedPaths.push(target.storagePath);
      uploadedAttachments.push({
        id: attachmentId,
        path: target.storagePath,
        file_name: target.standardizedFilename,
        name: target.standardizedFilename,
        original_name: file.name,
        mime_type: file.type,
        type: file.type,
        size: file.size,
        uploaded_at: uploadedAtIso,
        ...(resolvedFileLabel ? { file_label: resolvedFileLabel } : {}),
      });
    }

    return NextResponse.json(
      { attachments: uploadedAttachments },
      { status: 201 }
    );
  } catch (error) {
    console.error("Branch upload error:", error);
    return NextResponse.json(
      { error: "Unable to upload attachment files." },
      { status: 500 }
    );
  }
}
