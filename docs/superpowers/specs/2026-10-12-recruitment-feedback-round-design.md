# Recruitment feedback round — design

Date: 2026-10-12 · Branch: `main`

Eight independent changes requested by the recruitment team. Each is its own task.

## Decisions (from the user)

- "Job full" = number of applications with status `passed` ≥ `jobs.headcount`.
- Backup/restore = buttons in the Recruitment UI (download a file, upload to restore).
- Applicant status ↔ selection section: `screening` → คัดกรอง, `interview` → สัมภาษณ์, `probation` → การทดสอบงาน. Any other status: every section read-only.
- Work-test appointment carries a date **and** a time.
- There is no email system; "notification" means an in-page banner on the applicant's "ใบสมัครของฉัน" page (same as the existing interview banner).

## 1. Probation after interview

New order: `pending → screening → interview → probation → passed` (+ `rejected`).

- `frontend/my-app/lib/types.ts` `APP_STATUSES` — reorder. This drives the job pipeline board columns, `PipelineBar`, the admin and applicant filter tabs, `groupByStatus`/`countByStatus`.
- `frontend/my-app/components/app/status-stepper.tsx` `FULL_FLOW` + its doc comment.
- `frontend/my-app/components/admin/jobs/job-form.tsx` hint: "มีขั้นทดลองงานหลังสัมภาษณ์หรือไม่".
- Backend status values are unchanged; no data migration (status is a label, not an index).

## 2. Screening banner

`frontend/my-app/app/me/applications/page.tsx`: when `a.status === "screening"`, show a sky-coloured banner (same shape as the interview banner):
"อยู่ระหว่างการคัดกรอง เมื่อผ่านจะเข้าสู่การสัมภาษณ์ต่อไป".

## 3. Selection tab follows the status

Stage map (shared constant): `screening → screenings`, `interview → interviews`, `probation → work_tests`.

Frontend (`components/admin/applications/selection-panel.tsx`):
- `SelectionPanel` receives `status: AppStatus`.
- The section whose stage matches the status is editable (add form, save, delete). Every other section shows its rows read-only (no add form, no save/delete buttons) with a short line explaining when it becomes available, e.g. "เพิ่มได้เมื่อผู้สมัครอยู่ในสถานะ “สัมภาษณ์”".
- `Row` gets a `readOnly` prop; inputs disabled when read-only.

Backend (`handlers/screenings.go`, `interviews.go`, `worktests.go`):
- Helper `checkStage(c, applicationID, want string) bool` — reads `applications.status`; 404 if missing, 400 "สถานะใบสมัครไม่อยู่ในขั้น<label>" if it differs.
- Applied on Create / Update / Delete of each of the three record types (for update/delete, look up the record's `application_id`).
- Existing tests that create these records must first PATCH the application to the matching status.

## 4. การทดสอบงาน (work test) with appointment banner

- Schema: `ALTER TABLE work_tests ADD COLUMN IF NOT EXISTS test_time TIME NOT NULL DEFAULT '09:00'`. Change `test_date` to a date: `ALTER TABLE work_tests ALTER COLUMN test_date TYPE DATE USING (test_date + interval '7 hours')::date`. Existing rows were stored as the UTC instant of Bangkok midnight (previous day 17:00), so +7h recovers the intended day; once the column is DATE, re-running yields the same date (idempotent). This removes the current UTC-shift bug from `new Date(date+"T00:00").toISOString()`.
- Model `WorkTest`: `TestDate string` ("YYYY-MM-DD") and `TestTime string` ("HH:MM"), matching `Interview`. Validate both on create; update may change them.
- Route: move `GET /work-tests` from the `hr` group to `auth`. Non-HR callers see only work tests on their own applications (JOIN `applications`, filter `a.user_id`), with `test_result` and `test_note` blanked — same as `GetInterviews`.
- UI: section title "การทดสอบงาน", add button "นัดวันทดสอบงาน", toast "นัดวันทดสอบงานแล้ว", fields วันที่ + เวลา + หมายเหตุ. Row shows/edits date, time, result, note.
- Applicant page fetches `/work-tests` alongside `/interviews` and shows the next work test with date ≥ today (the applicant cannot see `test_result`, it is blanked, so the date alone decides): "นัดทดสอบงาน **<date>** เวลา **<HH:MM> น.**" (same banner style as the interview one). Not shown for `passed`/`rejected` applications.

## 5. Auto-close when full

Backend helper `closeIfFull(ctx, tx/db, jobID)`:
`UPDATE jobs SET status='closed' WHERE job_id=$1 AND status='open' AND (SELECT count(*) FROM applications WHERE job_id=$1 AND status='passed') >= headcount`.

Called:
- in `UpdateApplication` after a status change to `passed`;
- in `UpdateJob` after any update (headcount lowered, or someone reopened a full job).

Consequences already handled by existing code: the home page lists only `isJobOpen` jobs, and `checkJobOpen` rejects applications to closed jobs. `/jobs/:id` stays reachable (applicants link to it) and shows the job as closed.

Reopening: HR may set status back to `open`, but `UpdateJob` re-runs `closeIfFull`, so a still-full job closes again. The response returns the stored job so the UI shows the real status. The job form shows a hint next to status: "ปิดอัตโนมัติเมื่อผู้ผ่านการคัดเลือกครบจำนวนที่รับ".

## 6. Backup & restore

Routes (HR only): `GET /admin/backup` → JSON file download; `POST /admin/restore` (JSON body, the same file).

File format:
```json
{ "version": 1, "created_at": "...", "tables": { "users": [...], "jobs": [...], "applications": [...],
  "application_forms": [...], "application_documents": [...], "screenings": [...], "interviews": [...], "work_tests": [...] } }
```
- Rows are dumped generically: `SELECT row_to_json(t) FROM <table> t`. BYTEA becomes `\x…` hex text in `row_to_json`; on restore, `json_populate_recordset(null::<table>, $1)` turns it back. Every column round-trips without per-table Go structs.
- `sessions` is excluded, so after a restore everyone logs in again (including the restoring user).
- Restore runs in one transaction: validate `version == 1` and that every table key is known → `TRUNCATE users, jobs, applications, application_forms, application_documents, screenings, interviews, work_tests, sessions RESTART IDENTITY CASCADE` → `INSERT INTO <t> SELECT * FROM json_populate_recordset(null::<t>, $1)` in FK order → `SELECT setval(pg_get_serial_sequence('<t>','<pk>'), COALESCE(max(<pk>),1), max(<pk>) IS NOT NULL) FROM <t>` for each serial table. Any error rolls back everything.
- Request body limit for restore: 200 MB (documents are inlined).
- UI: new page `/admin/backup` linked from the admin nav ("สำรองข้อมูล"). Download button. Restore = file input + `ConfirmDialog` (destructive): "ข้อมูลปัจจุบันทั้งหมดจะถูกแทนที่ด้วยข้อมูลในไฟล์ และทุกคนต้องเข้าสู่ระบบใหม่". On success, clear the session and go to `/login`.
- Security note shown on the page: the file contains personal data and password hashes — store it somewhere safe.
- Test: seed → backup → change data → restore → data equals the snapshot; then insert a new row to prove the sequences are correct; a bad `version` → 400 with nothing changed.

## 7. Maximum age

- Schema: `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS max_age INT NULL CHECK (max_age BETWEEN 15 AND 70)`.
- Backend: `Job.MaxAge *int`, `jobCols`/`scanJob`, `CreateJob` insert, `UpdateJob` `Optional[int]` (same pattern as `min_age`). `checkRequirements` validates 15–70 and `max_age ≥ min_age`; on update the comparison uses the effective values (body value if set, otherwise the stored one). Error: "อายุสูงสุดต้องไม่น้อยกว่าอายุขั้นต่ำ".
- `meetsRequirements` (forms.go): age > max → "ตำแหน่งนี้รับอายุไม่เกิน %d ปี (อายุของคุณ %d ปี)".
- Frontend: `Job`/`Requirements` types; `checkRequirements` in `lib/application-form.ts` (same message); `requirementLines` → "อายุ 18-45 ปี" / "อายุไม่เกิน 45 ปี" / "อายุ 18 ปีขึ้นไป"; job form gets an "อายุสูงสุด (ปี)" field next to min age, optional, client validation mirrors backend.

## 8. Dashboard

`frontend/my-app/app/admin/page.tsx`:
- New `StatCard` "ผู้สมัครใหม่เดือนนี้" = applications whose `apply_date` is in the current calendar month (local time). Grid: `grid-cols-2 sm:grid-cols-3 xl:grid-cols-5`.
- New section "ผู้สมัครแยกตามตำแหน่ง": horizontal bar list, one row per job that has ≥1 application, sorted by count desc; label = job title, bar width proportional to the max, count shown at the end. Pure CSS (no chart library), single colour. New component `components/admin/dashboard/applicants-by-job.tsx`.

## Testing

- Backend: `cd backend && go test ./tests/...` (needs a `.env` with `DB_NAME` ending in `_test`).
- Frontend: `cd frontend/my-app && npm test && npm run lint && npm run build`.
- Each task adds or updates tests for its logic. Frontend `lib/*.test.ts` covers pure helpers (requirement lines and age checks, month counting if extracted).

## Out of scope

Email/push notifications, scheduled automatic backups, partial (applicant-only) restore.
