# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Branch Encoders (GenSan Branch & Malungon Branch):** Office staff operating on owner-approved desktop workstations who record daily notarized instruments, collect fees and acknowledgement receipts, upload supporting document scans/IDs, and generate `Judicial Form No. 143` printouts.
- **Owner / Supervising Notary Lawyer:** The legal practitioner overseeing both branches across office desktops and foldable mobile devices, responsible for approving branch devices/sessions, configuring active notarial books and commissions, auditing financial collections, reviewing scanned attachments side-by-side (`Approve` or `Flag with Note`), making audited corrections, and exporting registers.

## Product Purpose

Provide a tamper-evident, branch-separated notarial ledger and real-time lawyer audit portal across GenSan Branch and Malungon Branch that preserves a strict 1:1 digital replica of Philippine `Judicial Form No. 143 As Amended` while enabling remote verification and financial oversight.

## Positioning

Unlike generic office spreadsheets or editable CRUD databases, branch workstations operate strictly append-only with per-branch sequential entry numbers, live entry-number locking (`entry_number_locks`), owner-managed per-branch staff credentials (`branch_users`) with instant access revocation, mandatory workstation/device approval, private signed-URL document verification (`notarial-attachments`), and an immutable `audit_logs` diff trail exclusively controlled by the owner.

## Operating Context

- **Dual-Branch Daily Recording:** Encoders sign in with individual staff accounts (`branch_users`) or approved workstation logins and record instruments in real time (`Asia/Manila` UTC+8) against each branch's active Notarial Book and Series Year. The branch register defaults to **Current Page** (`latestPageNo`) with an on-demand **Entire Book** toggle.
- **Collection Recording & Pre-Upload Verification:** Encoders record **Amount Paid (₱)**, **Payment Type** (`Full Amount` or `Partial Payment`), and **Acknowledgement Receipt** (with the legacy `fee_amount` column retained as `0`), optionally attach supporting scans/IDs (`JPG`, `PNG`, `WebP`, `PDF` up to 10 MB), and verify every field in a confirmation modal before locking the entry.
- **Physical Register Printing & Book Capacity:** Each Notarial Book spans **Pages 2 to 106** (`105` physical pages, `5` entries per page, **525 entries maximum per book**) printed in landscape (`0.4in` margins) without altering the official `Judicial Form No. 143 As Amended` layout.
- **Mobile & Foldable Lawyer Review:** The owner accesses KPIs, review queues, side-by-side attachment viewers, staff management (`/owner/settings`), and print previews across a 360px folded cover screen, a 768px+ unfolded inner screen, and 1080p office desktops.

## Capabilities and Constraints

- **Strict Append-Only Branch Scope:** Branch sessions can only create entries and upload attachments to their own branch and active book; branches cannot edit, delete, or view entries or attachments belonging to another branch.
- **Per-Branch Entry Uniqueness & Live Record Locking:** `entry_number` (`1–525`, `page_no` `2–106`) is unique per `(branch_id, book_id)` with server-side conflict detection (`409 Conflict`), plus active entry locking (`entry_number_locks`, 120s TTL, 30s heartbeat, `423 Locked` submit protection, `sendBeacon` release) so two staff accounts cannot hold or submit the same entry number simultaneously.
- **Per-Branch Staff Accounts & Attribution:** The Owner can create, restore, reset passwords, immediately revoke, or delete individual `branch_users` accounts under GenSan Branch and Malungon Branch, storing `encoded_by_user_id` and `encoded_by_name` on each newly created entry.
- **Private Storage Access:** Scanned documents and IDs are stored in a private Supabase Storage bucket (`notarial-attachments`) and served only via short-lived (15-minute) role-verified signed URLs.
- **Audit Logging:** Logins, blocked mobile/device attempts, device approvals/revocations, staff account lifecycle changes, entry creations, lawyer approvals/flags, and owner edits (with mandatory edit reason and before/after diff snapshots) are persisted to `audit_logs`.
- **Print Preservation Constraint:** All screen theme updates, responsive adaptations, and owner audit controls must keep `@media print` output in `RegisterPrintSheet` 100% pure black-and-white 1:1 to `Judicial Form No. 143 As Amended`.
- **Technology Stack (Existing):** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, Supabase (Postgres + Private Storage), and SheetJS (`xlsx`).

## Brand Commitments

- Keep the Notary Public name, jurisdiction, appointment date, commission expiry, Book No., and Series Year dynamically driven by each branch's active `notarial_books` record (currently configured for Atty. Venchito M. Bangayan), keeping portal titles clean and free of hardcoded firm monograms or logos.

## Product Principles

- **Audit Integrity Over Convenience:** Never compromise append-only guarantees, device approvals, manual dual-entry of fees and amounts paid, or required review notes when flagging discrepancies.
- **Zero Print Drift:** Treat the 1:1 `Judicial Form No. 143 As Amended` print layout as an immutable legal artifact regardless of viewport or screen theme changes.
- **Ergonomic Clarity Across Screens:** Keep every branch encoding step, owner audit filter, and lawyer verification modal fast, legible, and touch-safe (`min-h-[44px]`) from 360px cover screens to 1080p office monitors.

## Accessibility & Inclusion

- Minimum `44px` interactive touch targets (`min-h-[44px]`) and `16px` mobile input text (`text-base md:text-sm`) to prevent iOS/Android auto-zoom and mis-taps on foldable devices.
- Minimum WCAG AA contrast (`>= 4.5:1` for body text) and distinct icon + text + color pairings on all review statuses (`For Review`, `Approved`, `Flagged`, `Locked`).
