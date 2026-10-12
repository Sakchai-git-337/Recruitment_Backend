# Recruitment Feedback Round Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the eight changes from the recruitment team's feedback: probation after interview, a screening banner, a selection tab gated by status, work-test appointments with a banner, auto-close when a job is full, backup/restore, maximum age, and dashboard additions.

**Architecture:** The backend is Go (gin + pgx) with an idempotent `database/schema.sql` that runs at startup. The frontend is Next.js 16 under `frontend/my-app`. Each task is a vertical slice (backend + frontend + tests) and lands as its own commit on `main`.

**Tech Stack:** Go 1.27, gin, pgx v5, PostgreSQL 17 (podman container `recruitment-postgres`), Next.js 16.3, React 19, Tailwind 4, node:test.

**Spec:** `docs/superpowers/specs/2026-10-12-recruitment-feedback-round-design.md`

## Global Constraints

- Work directly on `main`. One commit per task. Every commit message ends with a blank line and then `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- All user-facing copy is Thai, exactly as written in this plan.
- Add no new npm or Go dependencies.
- Frontend: before writing Next.js code, read the relevant guide in `frontend/my-app/node_modules/next/dist/docs/` (this Next.js version has breaking changes; see `frontend/my-app/AGENTS.md`).
- Backend tests need Postgres. Start it with `podman start recruitment-postgres`, then run `cd backend && DB_NAME=recruitment_test go test -count=1 ./tests/...`. `.env` says `Project_Test`, which the suffix guard rejects, so always pass `DB_NAME=recruitment_test`.
- Frontend checks: `cd frontend/my-app && npm test && npm run lint && npm run build`.
- `database/schema.sql` must stay idempotent, because it runs on every startup.
- Match the surrounding code style: terse comments, existing helpers (`httperr.Respond`, `httperr.RespondDB`, `httperr.ParseID`, `middleware.IsHR`, `middleware.CurrentUser`).

## Review Focus

1. Restoring a backup that contains no `recruitment` user would lock everyone out. The restore must reject it and leave the data unchanged (Task 6 test).
2. After a restore, newly created rows must not collide with restored IDs, which means the sequences are reset (Task 6 test).
3. A job auto-closed when full that HR reopens without raising the headcount closes again. Raising the headcount lets it stay open (Task 3 test).
4. A PATCH that sends only `max_age`, lower than the stored `min_age`, is rejected (Task 2 test).
5. A work test scheduled for today still shows the applicant banner, and one from yesterday does not (Task 4 `appointments.test.ts`).

---

### Task 1: Probation after interview + screening banner (frontend)

**Files:**
- Modify: `frontend/my-app/lib/types.ts:42` (`APP_STATUSES`)
- Modify: `frontend/my-app/components/app/status-stepper.tsx:5` (`FULL_FLOW`) and the doc comment at L61
- Modify: `frontend/my-app/components/admin/jobs/job-form.tsx:179` (hint)
- Modify: `frontend/my-app/app/me/applications/page.tsx` (banner)
- Test: `frontend/my-app/lib/lib.test.ts`

**Interfaces:**
- Produces: `APP_STATUSES = ["pending", "screening", "interview", "probation", "passed", "rejected"]`

- [ ] **Step 1: Write the failing test.** Append to `lib/lib.test.ts` (and add `APP_STATUSES` to the existing `./types.ts` import):

```ts
test("status order: probation comes after interview", () => {
  assert.deepEqual(APP_STATUSES, ["pending", "screening", "interview", "probation", "passed", "rejected"])
})
```

- [ ] **Step 2: Run `cd frontend/my-app && npm test`.** Expected: FAIL on "status order".

- [ ] **Step 3: Implement.**
  - `lib/types.ts`: `export const APP_STATUSES: AppStatus[] = ["pending", "screening", "interview", "probation", "passed", "rejected"]`
  - `status-stepper.tsx`: `const FULL_FLOW: AppStatus[] = ["pending", "screening", "interview", "probation", "passed"]`. In the comment, change the flow line to `pending -> screening -> interview -> probation -> passed`.
  - `job-form.tsx` L179: `hint="มีขั้นทดลองงานหลังสัมภาษณ์หรือไม่"`.
  - `app/me/applications/page.tsx`: add `Search` to the lucide import. Directly after the `<StatusStepper …/>` line, add:

```tsx
{a.status === "screening" && (
  <div className="mt-5 flex items-center gap-3 rounded-lg border border-sky-200 dark:border-sky-500/30 bg-sky-50 dark:bg-sky-500/10 px-4 py-3 text-sm text-sky-900 dark:text-sky-200">
    <Search className="size-5 shrink-0 text-sky-600 dark:text-sky-400" />
    <span>อยู่ระหว่างการคัดกรอง เมื่อผ่านจะเข้าสู่การสัมภาษณ์ต่อไป</span>
  </div>
)}
```

- [ ] **Step 4: Run `npm test && npm run lint && npm run build`.** Expected: all pass.

- [ ] **Step 5: Commit** with `feat: probation comes after interview; screening banner for applicants`.

---

### Task 2: Maximum age per job

**Files:**
- Modify: `backend/database/schema.sql` (after the `min_age` line)
- Modify: `backend/models/job.go` (add `MaxAge`)
- Modify: `backend/handlers/jobs.go` (`jobCols`, `scanJob`, `checkRequirements`, `CreateJob`, `UpdateJob`)
- Modify: `backend/handlers/forms.go:63-98` (`meetsRequirements`)
- Modify: `frontend/my-app/lib/types.ts` (`Job.max_age`)
- Modify: `frontend/my-app/lib/application-form.ts:383-414` (`Requirements`, `requirementLines`, `checkRequirements`)
- Modify: `frontend/my-app/components/admin/jobs/job-form.tsx` (field + validation + submit)
- Test: `backend/tests/forms_test.go` (`TestJobRequirements`), `frontend/my-app/lib/application-form.test.ts`

**Interfaces:**
- Produces: JSON field `max_age: number | null` on Job. Backend `checkRequirements(c *gin.Context, minAge, maxAge, minExp *int, minEdu *string) bool`.

- [ ] **Step 1: Write failing tests.**

Backend: add a new test to `backend/tests/forms_test.go`. It reuses the helpers `newFormEnv`, `mkJob`, `submit`, `validForm` and `goodFiles` already in that file, so read `TestJobRequirements` (L359) and `TestFormRejections` first to see how a job is patched and a form submitted.

```go
func TestJobMaxAge(t *testing.T) {
	r := newTestRouter(t)
	seedUser(t, "HR", "hr@x.com", "pw", "recruitment")
	hr := loginToken(t, r, "hr@x.com", "pw")
	w := doJSON(t, r, "POST", "/jobs", hr, jobBody(map[string]any{"min_age": 20, "max_age": 45}))
	if w.Code != 201 || decodeMap(t, w.Body.Bytes())["max_age"] != float64(45) {
		t.Fatalf("create: %d %s", w.Code, w.Body.String())
	}
	id := int(decodeMap(t, w.Body.Bytes())["job_id"].(float64))
	path := fmt.Sprintf("/jobs/%d", id)
	for _, body := range []map[string]any{{"max_age": 10}, {"max_age": 71}, {"max_age": 19}} { // 19 < stored min 20
		if w := doJSON(t, r, "PATCH", path, hr, body); w.Code != 400 {
			t.Fatalf("%v: want 400 got %d", body, w.Code)
		}
	}
	if w := doJSON(t, r, "POST", "/jobs", hr, jobBody(map[string]any{"min_age": 30, "max_age": 25})); w.Code != 400 {
		t.Fatalf("create max<min: %d", w.Code)
	}
	if w := doJSON(t, r, "PATCH", path, hr, map[string]any{"max_age": nil}); w.Code != 200 || decodeMap(t, w.Body.Bytes())["max_age"] != nil {
		t.Fatalf("clear: %d %s", w.Code, w.Body.String())
	}
}
```

Then, in the test that submits forms against requirements (`TestJobRequirements`, or a new sub-test in `TestFormRejections`), add a case: PATCH the job to `{"max_age": 25}`, submit `validForm()` (born 1995-05-20, so older than 25), and expect 400 with a body containing `ไม่เกิน 25 ปี`.

Frontend: append to the `job requirements` test in `lib/application-form.test.ts`:

```ts
assert.ok(validateStep(2, f, { max_age: age - 1 }).date_of_birth?.includes(`ไม่เกิน ${age - 1} ปี`))
assert.equal(validateStep(2, f, { max_age: age }).date_of_birth, undefined)
assert.deepEqual(requirementLines({ min_age: 18, max_age: 45 }), ["อายุ 18-45 ปี"])
assert.deepEqual(requirementLines({ max_age: 45 }), ["อายุไม่เกิน 45 ปี"])
```

- [ ] **Step 2: Run both test suites.** Expected: the new assertions fail. The Go side may fail to compile until `max_age` exists, which is fine.

- [ ] **Step 3: Implement the backend.**
  - `schema.sql`, after the `min_age` line: `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS max_age INT NULL CHECK (max_age BETWEEN 15 AND 70);`
  - `models/job.go`: after `MinAge`, add `MaxAge *int \`json:"max_age"\``.
  - `jobs.go` `jobCols`: `min_age, max_age, min_experience_years, min_education, created_at`. In `scanJob`, add `&j.MaxAge` after `&j.MinAge`.
  - `checkRequirements`:

```go
func checkRequirements(c *gin.Context, minAge, maxAge, minExp *int, minEdu *string) bool {
	switch {
	case minAge != nil && (*minAge < 15 || *minAge > 70):
		httperr.Respond(c, http.StatusBadRequest, "อายุขั้นต่ำต้องอยู่ระหว่าง 15-70 ปี")
	case maxAge != nil && (*maxAge < 15 || *maxAge > 70):
		httperr.Respond(c, http.StatusBadRequest, "อายุสูงสุดต้องอยู่ระหว่าง 15-70 ปี")
	case minAge != nil && maxAge != nil && *maxAge < *minAge:
		httperr.Respond(c, http.StatusBadRequest, "อายุสูงสุดต้องไม่น้อยกว่าอายุขั้นต่ำ")
	case minExp != nil && (*minExp < 0 || *minExp > 50):
		httperr.Respond(c, http.StatusBadRequest, "ประสบการณ์ขั้นต่ำต้องอยู่ระหว่าง 0-50 ปี")
	case minEdu != nil && *minEdu != "" && !educationLevels[*minEdu]:
		httperr.Respond(c, http.StatusBadRequest, "วุฒิการศึกษาขั้นต่ำไม่ถูกต้อง")
	default:
		return true
	}
	return false
}
```

  - `CreateJob`:
    - Call `checkRequirements(c, job.MinAge, job.MaxAge, job.MinExperienceYears, &job.MinEducation)`.
    - Change the INSERT column list to `min_age, max_age, min_experience_years, min_education`, with VALUES `$14..$17`.
    - Change the args to `job.MinAge, job.MaxAge, job.MinExperienceYears, job.MinEducation`.
  - `UpdateJob`:
    - Add `MaxAge models.Optional[int] \`json:"max_age"\`` to the body struct, and add `&& !data.MaxAge.Set` to the empty-body check.
    - Extend the current-values query to `SELECT salary_min, salary_max, min_age, max_age FROM jobs WHERE job_id = $1`, scanning into `&curMin, &curMax, &curMinAge, &curMaxAge`.
    - Compute the effective values, then call:

```go
effMinAge, effMaxAge := curMinAge, curMaxAge
if data.MinAge.Set {
	effMinAge = data.MinAge.Value
}
if data.MaxAge.Set {
	effMaxAge = data.MaxAge.Value
}
if !checkRequirements(c, effMinAge, effMaxAge, data.MinExperienceYears.Value, data.MinEducation) {
	return
}
```

    - In the UPDATE SQL, add `max_age = CASE WHEN $22::boolean THEN $23::int ELSE max_age END,` after the `min_age` line, and append `data.MaxAge.Set, data.MaxAge.Value` to the end of the args.
  - `forms.go` `meetsRequirements`:
    - Select `min_age, max_age, …` and scan `&minAge, &maxAge`.
    - Compute the age once when either bound is set.
    - After the min check, add:

```go
if maxAge != nil && age > *maxAge {
	return fmt.Sprintf("ตำแหน่งนี้รับอายุไม่เกิน %d ปี (อายุของคุณ %d ปี)", *maxAge, age), "date_of_birth", nil
}
```

- [ ] **Step 4: Implement the frontend.**
  - `types.ts` Job: `min_age: number | null; max_age: number | null; …`
  - `application-form.ts`:

```ts
export type Requirements = { min_age?: number | null; max_age?: number | null; min_experience_years?: number | null; min_education?: string }
```

    In `requirementLines`, replace the min_age line with:

```ts
const [lo, hi] = [req?.min_age ?? null, req?.max_age ?? null]
if (lo != null && hi != null) out.push(`อายุ ${lo}-${hi} ปี`)
else if (lo != null) out.push(`อายุ ${lo} ปีขึ้นไป`)
else if (hi != null) out.push(`อายุไม่เกิน ${hi} ปี`)
```

    In `checkRequirements`, replace the age block with:

```ts
if (sectionId === "personal" && (req.min_age != null || req.max_age != null) && !errors.date_of_birth) {
  const age = computeAge(String(form.date_of_birth ?? ""))
  if (age != null && req.min_age != null && age < req.min_age) errors.date_of_birth = `ตำแหน่งนี้รับอายุ ${req.min_age} ปีขึ้นไป (อายุของคุณ ${age} ปี)`
  else if (age != null && req.max_age != null && age > req.max_age) errors.date_of_birth = `ตำแหน่งนี้รับอายุไม่เกิน ${req.max_age} ปี (อายุของคุณ ${age} ปี)`
}
```

  - `job-form.tsx`:
    - Add `max_age: string` to `Values`.
    - In `toValues`: `max_age: j?.max_age != null ? String(j.max_age) : ""`.
    - In `validate`, after the min_age check:

```ts
const maxAge = num(v.max_age)
if (maxAge !== null && (!Number.isInteger(maxAge) || maxAge < 15 || maxAge > 70)) e.max_age = "ต้องเป็นจำนวนเต็ม 15-70"
else if (maxAge !== null && age !== null && !e.min_age && maxAge < age) e.max_age = "อายุสูงสุดต้องไม่น้อยกว่าอายุขั้นต่ำ"
```

    - In submit, add `max_age: num(v.max_age)` next to `min_age`.
    - Directly after the min_age `FormField`, add:

```tsx
<FormField label="อายุสูงสุด (ปี)" id="max_age" error={errors.max_age}>
  <Input id="max_age" type="number" min={15} max={70} value={v.max_age} onChange={(e) => set("max_age", e.target.value)} placeholder="เช่น 45" aria-invalid={!!errors.max_age} />
</FormField>
```

  - The wizard already passes `job` as `req` (`components/application/wizard.tsx:135`), so the new check runs there with no extra wiring.

- [ ] **Step 5: Run backend tests, then `npm test && npm run lint && npm run build`.** Expected: all pass.

- [ ] **Step 6: Commit** with `feat: optional maximum age per job`.

---

### Task 3: Auto-close a job when its passed applicants reach headcount

**Files:**
- Modify: `backend/handlers/jobs.go` (add `closeIfFull`, call it in `UpdateJob`)
- Modify: `backend/handlers/applications.go:246-317` (`UpdateApplication`)
- Modify: `frontend/my-app/components/admin/jobs/job-form.tsx:167` (status hint)
- Test: `backend/tests/jobs_admin_test.go`

**Interfaces:**
- Produces: `func closeIfFull(ctx context.Context, jobID int) error` in package `handlers`.

- [ ] **Step 1: Write the failing test** in `backend/tests/jobs_admin_test.go`:

```go
func TestJobClosesWhenFull(t *testing.T) {
	r := newTestRouter(t)
	seedUser(t, "HR", "hr@x.com", "pw", "recruitment")
	a := seedUser(t, "A", "a@x.com", "pw", "applicant")
	b := seedUser(t, "B", "b@x.com", "pw", "applicant")
	c := seedUser(t, "C", "c@x.com", "pw", "applicant")
	hr := loginToken(t, r, "hr@x.com", "pw")
	j := decodeMap(t, doJSON(t, r, "POST", "/jobs", hr, jobBody(map[string]any{"headcount": 1})).Body.Bytes())
	jobPath := fmt.Sprintf("/jobs/%d", int(j["job_id"].(float64)))
	mk := func(uid int) string {
		w := doJSON(t, r, "POST", "/applications", hr, map[string]any{"user_id": uid, "job_id": j["job_id"]})
		if w.Code != 201 {
			t.Fatalf("apply: %d %s", w.Code, w.Body.String())
		}
		return fmt.Sprintf("/applications/%d", int(decodeMap(t, w.Body.Bytes())["application_id"].(float64)))
	}
	status := func() any { return decodeMap(t, doJSON(t, r, "GET", jobPath, "", nil).Body.Bytes())["status"] }
	appA := mk(a.UserID)
	mk(b.UserID)
	if w := doJSON(t, r, "PATCH", appA, hr, map[string]any{"status": "interview"}); w.Code != 200 || status() != "open" {
		t.Fatalf("not passed yet: %d %v", w.Code, status())
	}
	if w := doJSON(t, r, "PATCH", appA, hr, map[string]any{"status": "passed"}); w.Code != 200 || status() != "closed" {
		t.Fatalf("full: %d %v", w.Code, status())
	}
	if w := doJSON(t, r, "POST", "/applications", hr, map[string]any{"user_id": c.UserID, "job_id": j["job_id"]}); w.Code != 400 {
		t.Fatalf("apply to full job: %d", w.Code)
	}
	if w := doJSON(t, r, "PATCH", jobPath, hr, map[string]any{"status": "open"}); w.Code != 200 || decodeMap(t, w.Body.Bytes())["status"] != "closed" {
		t.Fatalf("reopen while full must stay closed: %d %s", w.Code, w.Body.String())
	}
	if w := doJSON(t, r, "PATCH", jobPath, hr, map[string]any{"status": "open", "headcount": 2}); w.Code != 200 || decodeMap(t, w.Body.Bytes())["status"] != "open" {
		t.Fatalf("reopen with room: %d %s", w.Code, w.Body.String())
	}
	if w := doJSON(t, r, "PATCH", appA+"x", hr, map[string]any{"status": "passed"}); w.Code != 400 {
		t.Fatalf("bad id: %d", w.Code)
	}
	if w := doJSON(t, r, "PATCH", "/applications/99999", hr, map[string]any{"status": "passed"}); w.Code != 404 {
		t.Fatalf("missing app: %d", w.Code)
	}
}
```

- [ ] **Step 2: Run the backend tests.** Expected: FAIL at "full" (status stays open).

- [ ] **Step 3: Implement.**
  - In `jobs.go`:

```go
// closeIfFull closes an open job once its passed applications reach headcount.
func closeIfFull(ctx context.Context, jobID int) error {
	_, err := database.DB.Exec(ctx, `
		UPDATE jobs SET status = 'closed'
		WHERE job_id = $1 AND status = 'open'
		  AND (SELECT count(*) FROM applications WHERE job_id = $1 AND status = 'passed') >= headcount`, jobID)
	return err
}
```

  - In `UpdateJob`, after the UPDATE … RETURNING scan succeeds, add:

```go
if job.Status == "open" {
	if err := closeIfFull(context.Background(), id); err != nil {
		httperr.RespondDB(c, err)
		return
	}
	if err := scanJob(database.DB.QueryRow(context.Background(), `SELECT `+jobCols+` FROM jobs WHERE job_id = $1`, id), &job); err != nil {
		httperr.RespondDB(c, err)
		return
	}
}
```

  - In `UpdateApplication`, change the `database.DB.Exec(…)` UPDATE to `QueryRow` with `RETURNING job_id`, scanning into `var jobID int`. Map `pgx.ErrNoRows` to `httperr.Respond(c, http.StatusNotFound, "ไม่พบข้อมูล")` and remove the `RowsAffected` check. Then add:

```go
if data.Status != nil && *data.Status == "passed" {
	if err := closeIfFull(context.Background(), jobID); err != nil {
		httperr.RespondDB(c, err)
		return
	}
}
```

  - `job-form.tsx` L167, the status `FormField`: add `hint="ปิดอัตโนมัติเมื่อผู้ผ่านการคัดเลือกครบจำนวนที่รับ"`.
  - Nothing else is needed for hiding. The home page already filters out closed jobs (`app/page.tsx:33`, `isJobOpen`), and `checkJobOpen` rejects applications to closed jobs.

- [ ] **Step 4: Run the backend tests, then `npm run lint && npm run build`.** Expected: all pass.

- [ ] **Step 5: Commit** with `feat: close a job automatically once enough applicants pass`.

---

### Task 4: Work test → "การทดสอบงาน" with date + time and an applicant banner

**Files:**
- Modify: `backend/database/schema.sql` (after the `work_tests` table)
- Modify: `backend/models/worktest.go` (find it with `grep -rn "type WorkTest" backend/models`)
- Modify: `backend/handlers/worktests.go` (select helper, Create, Get, GetByID, Update)
- Modify: `backend/routes/routes.go` (move `GET /work-tests` to `auth`)
- Modify: `backend/tests/stages_test.go` (new payload shape + applicant scoping)
- Modify: `frontend/my-app/lib/types.ts` (`WorkTest.test_time`)
- Create: `frontend/my-app/lib/appointments.ts`, `frontend/my-app/lib/appointments.test.ts`
- Modify: `frontend/my-app/components/admin/applications/selection-panel.tsx` (`WorkTestRow`, `AddWorkTest`, section title)
- Modify: `frontend/my-app/app/me/applications/page.tsx` (fetch + banner)
- Modify: `frontend/my-app/package.json` `test` script only if `lib/*.test.ts` does not already pick up the new file (it does)

**Interfaces:**
- Produces: the WorkTest JSON shape is `{ test_id, application_id, assigned_by, test_date: "YYYY-MM-DD", test_time: "HH:MM:SS", test_result, test_note }`. POST and PATCH accept `test_date` as "YYYY-MM-DD" and `test_time` as "HH:MM".
- Produces: `nextWorkTest(appId: number, tests: WorkTest[], today: string): WorkTest | undefined` in `lib/appointments.ts`.

- [ ] **Step 1: Write failing tests.**

Backend: in `stages_test.go`, change every `/work-tests` POST body. Replace `"test_date": "2026-11-03T09:00:00Z"` with `"test_date": "2026-11-03", "test_time": "09:00"`. Keep `"wt no date"`, which sends neither, as a 400 case. Add a 400 case that has `test_date` but no `test_time`. After "wt get", assert `w["test_date"] == "2026-11-03" && w["test_time"] == "09:00:00"`. In the "applicant scoping" sub-test, add:

```go
var wts []map[string]any
json.Unmarshal(must("wt list", 200, "GET", "/work-tests", ta, nil), &wts)
if len(wts) != 1 || int(wts[0]["test_id"].(float64)) != wt.TestID || wts[0]["test_result"] != "" || wts[0]["test_note"] != "" {
	t.Fatalf("%v", wts)
}
```

This expects exactly 1 entry because user A owns `wt` and user B owns `wt2`.

Frontend: create `lib/appointments.test.ts`:

```ts
import { test } from "node:test"
import assert from "node:assert/strict"
import { nextWorkTest } from "./appointments.ts"
import type { WorkTest } from "./types.ts"

const wt = (id: number, app: number, date: string, time = "09:00:00"): WorkTest => ({
  test_id: id, application_id: app, assigned_by: 1, test_date: date, test_time: time, test_result: "", test_note: "",
})

test("nextWorkTest: earliest upcoming for this application, today included", () => {
  const list = [wt(1, 1, "2026-10-11"), wt(2, 1, "2026-10-14"), wt(3, 1, "2026-10-12", "13:00:00"), wt(4, 2, "2026-10-12")]
  assert.equal(nextWorkTest(1, list, "2026-10-12")?.test_id, 3)
  assert.equal(nextWorkTest(1, [wt(1, 1, "2026-10-11")], "2026-10-12"), undefined)
})
```

- [ ] **Step 2: Run both suites.** Expected: FAIL (missing `test_time` and the missing module).

- [ ] **Step 3: Implement the backend.**
  - `schema.sql`, after the `CREATE TABLE IF NOT EXISTS work_tests (…)` block:

```sql
-- appointment time; test_date becomes a plain date (old rows held the UTC instant of Bangkok midnight)
ALTER TABLE work_tests ADD COLUMN IF NOT EXISTS test_time TIME NOT NULL DEFAULT '09:00';
DO $$ BEGIN
  IF (SELECT data_type FROM information_schema.columns WHERE table_name = 'work_tests' AND column_name = 'test_date') <> 'date' THEN
    ALTER TABLE work_tests ALTER COLUMN test_date TYPE DATE USING (test_date + interval '7 hours')::date;
  END IF;
END $$;
```

  - The model: `TestDate string \`json:"test_date"\`` and `TestTime string \`json:"test_time"\``. Drop the `time` import if it is now unused.
  - `worktests.go`:

```go
const workTestSelect = `
	SELECT w.test_id, w.application_id, w.assigned_by, w.test_date::text, w.test_time::text, w.test_result, w.test_note
	FROM work_tests w
	JOIN applications a ON a.application_id = w.application_id
`

func scanWorkTest(row pgx.Row, w *models.WorkTest) error {
	return row.Scan(&w.TestID, &w.ApplicationID, &w.AssignedBy, &w.TestDate, &w.TestTime, &w.TestResult, &w.TestNote)
}
```

    - `CreateWorkTest`: require `test.ApplicationID != 0 && test.TestDate != "" && test.TestTime != ""`, otherwise 400 `"ต้องระบุ application_id, test_date และ test_time"`. INSERT `(application_id, assigned_by, test_date, test_time, test_result, test_note) VALUES ($1, $2, $3::date, $4::time, $5, $6) RETURNING test_id`. A bad date or time fails the cast, and `RespondDB` maps that to 400, the same as interviews.
    - `GetWorkTests`: rewrite in the `GetInterviews` style:
      - Start from `workTestSelect + " WHERE 1=1"` and use an `add` helper.
      - Filter on `w.application_id`.
      - For non-HR callers, add `a.user_id = CurrentUser`.
      - Order by `w.test_id`. For non-HR callers, blank `TestResult` and `TestNote`.
    - `GetWorkTestByID`: `scanWorkTest(QueryRow(workTestSelect+" WHERE w.test_id = $1", id))`. It stays HR-only.
    - `UpdateWorkTest`: the body uses `TestDate *string` and `TestTime *string`. The SQL sets `test_date = COALESCE($1::date, test_date), test_time = COALESCE($2::time, test_time), test_result = COALESCE($3, test_result), test_note = COALESCE($4, test_note) WHERE test_id = $5`. Update the empty-body check and its message to `"ต้องระบุ test_date, test_time, test_result หรือ test_note"`.
  - `routes.go`: delete `hr.GET("/work-tests", …)` and add `auth.GET("/work-tests", handlers.GetWorkTests)` next to `auth.GET("/interviews", …)`.

- [ ] **Step 4: Implement the frontend.**
  - `types.ts`: `WorkTest` gains `test_time: string`.
  - `lib/appointments.ts`:

```ts
import type { WorkTest } from "./types.ts"

/** earliest work test for this application dated today or later */
export function nextWorkTest(appId: number, tests: WorkTest[], today: string): WorkTest | undefined {
  return tests
    .filter((w) => w.application_id === appId && w.test_date.slice(0, 10) >= today)
    .sort((a, b) => (a.test_date + a.test_time).localeCompare(b.test_date + b.test_time))[0]
}
```

  - `selection-panel.tsx`, `WorkTestRow`: add date and time state (`day(w.test_date)`, `time(w.test_time)`), and set `canSave={!!date && !!t}`. The PATCH body is `{ test_date: date, test_time: t, test_result: result, test_note: note }`. The fields are วันที่ (date), เวลา (time), ผล (Pick), and หมายเหตุ. Drop the `meta` line.
  - `AddWorkTest`:

```tsx
function AddWorkTest({ appId, run, busy }: { appId: number } & P) {
  const [date, setDate] = useState("")
  const [t, setT] = useState("")
  const [note, setNote] = useState("")
  return (
    <AddForm busy={busy} label="นัดวันทดสอบงาน" onSubmit={() =>
      run(() => api("/work-tests", { method: "POST", body: { application_id: appId, test_date: date, test_time: t, test_result: "pending", test_note: note } }), "นัดวันทดสอบงานแล้ว")
        .then((ok) => { if (ok) { setDate(""); setT(""); setNote("") } return ok })}>
      <FormField label="วันที่" required><Input type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></FormField>
      <FormField label="เวลา" required><Input type="time" required value={t} onChange={(e) => setT(e.target.value)} /></FormField>
      <FormField label="หมายเหตุ"><Input value={note} onChange={(e) => setNote(e.target.value)} /></FormField>
    </AddForm>
  )
}
```

  - In `SelectionPanel`, change the third Section to `title="การทดสอบงาน"` and `empty="ยังไม่มีการนัดทดสอบงาน"`.
  - `app/me/applications/page.tsx`:
    - `fetchAll` also fetches `api<WorkTest[]>("/work-tests")`, and the state shape becomes `{ apps, interviews, workTests }`.
    - Add an import of `nextWorkTest` from `@/lib/appointments`, plus `WorkTest`, and `ClipboardCheck` from lucide.
    - Next to `iv`, compute `const wt = a.status === "rejected" || a.status === "passed" ? undefined : nextWorkTest(a.application_id, data.workTests, localToday())`.
    - After the interview banner, render the same amber banner with `ClipboardCheck` and the text `นัดทดสอบงาน <b>{formatDate(wt.test_date)}</b> เวลา <b>{wt.test_time.slice(0, 5)} น.</b>`.
    - Change the PageHeader description to `"ติดตามสถานะใบสมัครและนัดหมายของคุณ"`.

- [ ] **Step 5: Run the backend tests, then `npm test && npm run lint && npm run build`.** Expected: all pass.

- [ ] **Step 6: Commit** with `feat: work-test appointments with date and time, shown to the applicant`.

---

### Task 5: Selection tab follows the application status

**Files:**
- Create: `backend/handlers/stages.go`
- Modify: `backend/handlers/screenings.go` (Create/Update + `deleteByID`), `interviews.go` (Create/Update/Delete), `worktests.go` (Create/Update/Delete)
- Modify: `backend/tests/stages_test.go` (put applications at the right status before each record type, and add gating assertions)
- Modify: `frontend/my-app/components/admin/applications/selection-panel.tsx`
- Modify: `frontend/my-app/app/admin/applications/[id]/page.tsx` (pass `status`)

**Interfaces:**
- Consumes: Task 4's work-test handlers and `AddWorkTest`/`WorkTestRow`.
- Produces: `checkStage(c *gin.Context, appID int, want string) bool` and `checkRecordStage(c *gin.Context, table, col string, id int, want string) bool`. `deleteByID(c, table, col, msg, stage string)`.

- [ ] **Step 1: Write failing tests.** In `stages_test.go`, restructure the setup:
  - Create the job with `"has_probation": true`.
  - Before creating screenings, PATCH both apps to `screening`. Assert first that `POST /screenings` for an app still at `pending` returns 400.
  - Before the interviews block, PATCH both apps to `interview`. Then assert:
    - `POST /screenings` for appA → 400.
    - `PATCH /screenings/{sc.ScreeningID}` → 400.
    - `DELETE /screenings/{sc.ScreeningID}` → 400.
  - Before the work-test block, PATCH both apps to `probation`. Assert that `POST /interviews` for appA → 400.
  - The existing PATCH sub-tests for screenings and interviews must now run while the app is at the matching status. Reorder them, or PATCH the status back before them, so that each mutation happens in its own stage.
  - The "delete" sub-test deletes `sc2`, `iv2` and `wt`. Before each DELETE, PATCH appB or appA to the matching status.
  - Add `POST /screenings` with `"application_id": 99999` → 404.

- [ ] **Step 2: Run the backend tests.** Expected: FAIL on the new 400 assertions.

- [ ] **Step 3: Implement the backend.** Create `handlers/stages.go`:

```go
package handlers

import (
	"context"
	"errors"
	"net/http"

	"backend/database"
	"backend/httperr"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
)

var stageLabel = map[string]string{"screening": "คัดกรอง", "interview": "สัมภาษณ์", "probation": "ทดลองงาน"}

// checkStage responds and returns false unless the application exists and its status is want.
func checkStage(c *gin.Context, appID int, want string) bool {
	var status string
	err := database.DB.QueryRow(context.Background(), `SELECT status FROM applications WHERE application_id = $1`, appID).Scan(&status)
	if errors.Is(err, pgx.ErrNoRows) {
		httperr.Respond(c, http.StatusNotFound, "ไม่พบใบสมัคร")
		return false
	}
	if err != nil {
		httperr.RespondDB(c, err)
		return false
	}
	if status != want {
		httperr.Respond(c, http.StatusBadRequest, "ใบสมัครต้องอยู่ในสถานะ “"+stageLabel[want]+"” จึงจะจัดการส่วนนี้ได้")
		return false
	}
	return true
}

// checkRecordStage looks up a stage record's application, then checkStage. table/col are constants from callers.
func checkRecordStage(c *gin.Context, table, col string, id int, want string) bool {
	var appID int
	err := database.DB.QueryRow(context.Background(), `SELECT application_id FROM `+table+` WHERE `+col+` = $1`, id).Scan(&appID)
	if errors.Is(err, pgx.ErrNoRows) {
		httperr.Respond(c, http.StatusNotFound, "ไม่พบข้อมูล")
		return false
	}
	if err != nil {
		httperr.RespondDB(c, err)
		return false
	}
	return checkStage(c, appID, want)
}
```

  Wire it in:
  - `CreateScreening`, after validation: `if !checkStage(c, screening.ApplicationID, "screening") { return }`.
  - `CreateInterview`: the same with `"interview"`.
  - `CreateWorkTest`: the same with `"probation"`.
  - `UpdateScreening`, `UpdateInterview`, `UpdateWorkTest`: after `ParseID` and body validation, `if !checkRecordStage(c, "screenings", "screening_id", id, "screening") { return }`. Use `("interviews", "interview_id", …, "interview")` and `("work_tests", "test_id", …, "probation")` respectively.
  - `deleteByID` gains a `stage string` parameter. After `ParseID`, it runs `if !checkRecordStage(c, table, col, id, stage) { return }`. Callers pass `"screening"`, `"interview"` and `"probation"`.

- [ ] **Step 4: Implement the frontend.** In `selection-panel.tsx`:
  - Import `APP_STATUS_LABEL` and `type AppStatus`.
  - `Row` gets `readOnly?: boolean`:
    - Wrap the children grid in `<fieldset disabled={readOnly} className="contents">…</fieldset>`. The grid div keeps its class; the fieldset goes around it.
    - Render the save/delete footer only when `!readOnly`.
  - `ScreeningRow`, `InterviewRow` and `WorkTestRow` accept `readOnly` and pass it to `Row`. `P` becomes `{ run: Run; busy: boolean; readOnly?: boolean }`.
  - `Section`'s `form` prop becomes `form: ReactNode | null`. When it is null, render this footer instead of the form:

```tsx
<div className="rounded-b-xl border-t bg-muted/60 p-5 text-sm text-muted-foreground">{lockedHint}</div>
```

    Pass `lockedHint` as a prop.
  - `SelectionPanel` takes `status: AppStatus`:

```tsx
const open = (stage: AppStatus) => status === stage
const hint = (stage: AppStatus) => `เพิ่มหรือแก้ไขได้เมื่อผู้สมัครอยู่ในสถานะ “${APP_STATUS_LABEL[stage]}”`
// e.g. screening:
<Section title="คัดกรอง" icon={ListChecks} empty="ยังไม่มีการคัดกรอง" lockedHint={hint("screening")}
  list={screenings.map((s) => <ScreeningRow key={s.screening_id} s={s} {...p} readOnly={!open("screening")} />)}
  form={open("screening") ? <AddScreening appId={appId} {...p} /> : null} />
```

    Do the same for interviews (`"interview"`) and work tests (`"probation"`).
  - `app/admin/applications/[id]/page.tsx`: pass `status={app.status}` to `SelectionPanel`.

- [ ] **Step 5: Run the backend tests, then `npm test && npm run lint && npm run build`.** Expected: all pass.

- [ ] **Step 6: Commit** with `feat: selection records can only be changed at their own stage`.

---

### Task 6: Backup and restore

**Files:**
- Create: `backend/handlers/backup.go`
- Modify: `backend/routes/routes.go` (two HR routes)
- Create: `backend/tests/backup_test.go`
- Create: `frontend/my-app/app/admin/backup/page.tsx`
- Modify: `frontend/my-app/components/app/admin-shell.tsx` (NAV entry)

**Interfaces:**
- Produces: `GET /admin/backup` returns `{ version: 1, created_at, tables: { <table>: [rows…] } }`. `POST /admin/restore` takes the same JSON and returns `{ message }`.

- [ ] **Step 1: Write the failing test** in `backend/tests/backup_test.go`:

```go
package tests

import (
	"encoding/json"
	"fmt"
	"testing"
)

func TestBackupRestore(t *testing.T) {
	r := newTestRouter(t)
	seedUser(t, "HR", "hr@x.com", "pw", "recruitment")
	a := seedUser(t, "A", "a@x.com", "pw", "applicant")
	hr := loginToken(t, r, "hr@x.com", "pw")
	j := decodeMap(t, doJSON(t, r, "POST", "/jobs", hr, jobBody(nil)).Body.Bytes())
	doJSON(t, r, "POST", "/applications", hr, map[string]any{"user_id": a.UserID, "job_id": j["job_id"]})

	ta := loginToken(t, r, "a@x.com", "pw")
	if w := doJSON(t, r, "GET", "/admin/backup", ta, nil); w.Code != 403 {
		t.Fatalf("applicant backup: %d", w.Code)
	}
	w := doJSON(t, r, "GET", "/admin/backup", hr, nil)
	if w.Code != 200 {
		t.Fatalf("backup: %d %s", w.Code, w.Body.String())
	}
	var snap map[string]any
	json.Unmarshal(w.Body.Bytes(), &snap)

	// change data, then restore
	doJSON(t, r, "DELETE", fmt.Sprintf("/jobs/%d", int(j["job_id"].(float64))), hr, nil)
	if w := doJSON(t, r, "POST", "/admin/restore", hr, snap); w.Code != 200 {
		t.Fatalf("restore: %d %s", w.Code, w.Body.String())
	}
	hr = loginToken(t, r, "hr@x.com", "pw") // sessions are wiped by restore
	var apps []map[string]any
	json.Unmarshal(doJSON(t, r, "GET", "/applications", hr, nil).Body.Bytes(), &apps)
	if len(apps) != 1 || apps[0]["job_title"] != "Dev" {
		t.Fatalf("restored apps: %v", apps)
	}
	// sequences: a new job gets a fresh id
	if w := doJSON(t, r, "POST", "/jobs", hr, jobBody(nil)); w.Code != 201 {
		t.Fatalf("insert after restore: %d %s", w.Code, w.Body.String())
	}

	// bad version and a file without any recruitment user are rejected, data untouched
	bad := map[string]any{"version": 2, "tables": snap["tables"]}
	if w := doJSON(t, r, "POST", "/admin/restore", hr, bad); w.Code != 400 {
		t.Fatalf("bad version: %d", w.Code)
	}
	noHR := map[string]any{"version": 1, "tables": map[string]any{"users": []any{}}}
	if w := doJSON(t, r, "POST", "/admin/restore", hr, noHR); w.Code != 400 {
		t.Fatalf("no recruitment user: %d", w.Code)
	}
	unknown := map[string]any{"version": 1, "tables": map[string]any{"sessions": []any{}}}
	if w := doJSON(t, r, "POST", "/admin/restore", hr, unknown); w.Code != 400 {
		t.Fatalf("unknown table: %d", w.Code)
	}
	if w := doJSON(t, r, "GET", "/jobs", "", nil); len(decodeList(t, w.Body.Bytes())) != 2 {
		t.Fatalf("data changed by a rejected restore: %s", w.Body.String())
	}
}

func decodeList(t *testing.T, b []byte) []any {
	t.Helper()
	var l []any
	if err := json.Unmarshal(b, &l); err != nil {
		t.Fatal(err)
	}
	return l
}
```

  Also add one document round-trip. Before taking the snapshot, use the multipart submit helpers in `forms_test.go` (`newFormEnv` and `submit` with `goodFiles()`) to create an application that has documents. After the restore, check that `GET /documents/:id` returns the same bytes. Use whichever setup is simplest: if `newFormEnv` builds its own router and users, run this round-trip as a second test function, `TestBackupRestoreDocuments`.

- [ ] **Step 2: Run the backend tests.** Expected: FAIL with 404 on `/admin/backup`.

- [ ] **Step 3: Implement** `backend/handlers/backup.go`:

```go
package handlers

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"backend/database"
	"backend/httperr"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
)

// backupTables in FK-safe insert order; pk "" = no serial sequence. sessions are never backed up.
var backupTables = []struct{ name, pk string }{
	{"users", "user_id"}, {"jobs", "job_id"}, {"applications", "application_id"},
	{"application_forms", ""}, {"application_documents", "document_id"},
	{"screenings", "screening_id"}, {"interviews", "interview_id"}, {"work_tests", "test_id"},
}

const backupVersion = 1

// Backup dumps every table as JSON rows (BYTEA becomes "\x…" hex) from one consistent snapshot.
func Backup(c *gin.Context) {
	ctx := context.Background()
	tx, err := database.DB.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		httperr.RespondDB(c, err)
		return
	}
	defer tx.Rollback(ctx)
	tables := map[string]json.RawMessage{}
	for _, t := range backupTables {
		var raw []byte
		if err := tx.QueryRow(ctx, `SELECT COALESCE(json_agg(t), '[]') FROM `+t.name+` t`).Scan(&raw); err != nil {
			httperr.RespondDB(c, err)
			return
		}
		tables[t.name] = raw
	}
	now := time.Now()
	c.Header("Content-Disposition", `attachment; filename="mairu-backup-`+now.Format("2006-01-02")+`.json"`)
	c.JSON(http.StatusOK, gin.H{"version": backupVersion, "created_at": now, "tables": tables})
}

// Restore replaces ALL data with the file's, in one transaction; any error leaves the database untouched.
func Restore(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 200<<20)
	var in struct {
		Version int                        `json:"version"`
		Tables  map[string]json.RawMessage `json:"tables"`
	}
	if err := c.ShouldBindJSON(&in); err != nil || in.Version != backupVersion {
		httperr.Respond(c, http.StatusBadRequest, "ไฟล์สำรองข้อมูลไม่ถูกต้อง")
		return
	}
	known := map[string]bool{}
	for _, t := range backupTables {
		known[t.name] = true
	}
	for k := range in.Tables {
		if !known[k] {
			httperr.Respond(c, http.StatusBadRequest, "ไฟล์สำรองข้อมูลไม่ถูกต้อง")
			return
		}
	}

	ctx := context.Background()
	tx, err := database.DB.Begin(ctx)
	if err != nil {
		httperr.RespondDB(c, err)
		return
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `TRUNCATE users, jobs, applications, application_forms, application_documents,
		screenings, interviews, work_tests, sessions RESTART IDENTITY CASCADE`); err != nil {
		httperr.RespondDB(c, err)
		return
	}
	for _, t := range backupTables {
		rows := in.Tables[t.name]
		if len(rows) == 0 || string(rows) == "null" {
			rows = json.RawMessage("[]")
		}
		if _, err := tx.Exec(ctx, `INSERT INTO `+t.name+` SELECT * FROM json_populate_recordset(null::`+t.name+`, $1::json)`, string(rows)); err != nil {
			httperr.Respond(c, http.StatusBadRequest, "ไฟล์สำรองข้อมูลไม่ถูกต้อง")
			return
		}
		if t.pk != "" {
			if _, err := tx.Exec(ctx, `SELECT setval(pg_get_serial_sequence('`+t.name+`', '`+t.pk+`'), COALESCE(max(`+t.pk+`), 0) + 1, false) FROM `+t.name); err != nil {
				httperr.RespondDB(c, err)
				return
			}
		}
	}
	var hasHR bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM users WHERE role = 'recruitment')`).Scan(&hasHR); err != nil {
		httperr.RespondDB(c, err)
		return
	}
	if !hasHR {
		httperr.Respond(c, http.StatusBadRequest, "ไฟล์สำรองต้องมีผู้ใช้ Recruitment อย่างน้อย 1 คน")
		return
	}
	if err := tx.Commit(ctx); err != nil {
		httperr.RespondDB(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "กู้คืนข้อมูลแล้ว"})
}
```

  In `routes.go`, inside the `hr` group, add:

```go
hr.GET("/admin/backup", handlers.Backup)
hr.POST("/admin/restore", handlers.Restore)
```

  If `json_populate_recordset` rejects the `\x…` text for BYTEA, or a TIMESTAMP format, the document round-trip test will show it. Fix it in SQL rather than in Go structs.

- [ ] **Step 4: Run the backend tests.** Expected: PASS.

- [ ] **Step 5: Implement the frontend page** `app/admin/backup/page.tsx`. It is a client component; `app/admin/layout.tsx` already guards the role.

```tsx
"use client"

import { useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { DatabaseBackup, Download, Upload, ShieldAlert } from "lucide-react"
import { api, logout } from "@/lib/api"
import { localToday } from "@/lib/job-closed"
import { PageHeader } from "@/components/app/page-header"
import { ConfirmDialog } from "@/components/app/confirm-dialog"
import { Button } from "@/components/ui/button"

export default function BackupPage() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const input = useRef<HTMLInputElement>(null)

  async function download() {
    setBusy(true)
    try {
      const data = await api<unknown>("/admin/backup")
      const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }))
      const a = Object.assign(document.createElement("a"), { href: url, download: `mairu-backup-${localToday()}.json` })
      a.click()
      URL.revokeObjectURL(url)
      toast.success("ดาวน์โหลดไฟล์สำรองแล้ว")
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "สำรองข้อมูลไม่สำเร็จ")
    } finally {
      setBusy(false)
    }
  }

  async function restore() {
    if (!file) return
    let body: unknown
    try {
      body = JSON.parse(await file.text())
    } catch {
      throw new Error("ไฟล์สำรองข้อมูลไม่ถูกต้อง")
    }
    await api("/admin/restore", { method: "POST", body })
    toast.success("กู้คืนข้อมูลแล้ว กรุณาเข้าสู่ระบบใหม่")
    logout()
    router.replace("/login")
  }

  return (
    <>
      <PageHeader title="สำรองข้อมูล" description="ดาวน์โหลดข้อมูลทั้งหมดเก็บไว้ และกู้คืนเมื่อระบบมีปัญหา" />
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border bg-card p-5 shadow-xs">
          <h2 className="flex items-center gap-2 font-semibold text-foreground"><DatabaseBackup className="size-5" />สำรองข้อมูล</h2>
          <p className="mt-1 text-sm text-muted-foreground">ไฟล์เดียวรวมผู้ใช้ ตำแหน่งงาน ใบสมัคร ผลการคัดเลือก และเอกสารแนบทั้งหมด</p>
          <Button className="mt-4" disabled={busy} onClick={download}><Download className="size-4" />ดาวน์โหลดไฟล์สำรอง</Button>
        </section>
        <section className="rounded-xl border bg-card p-5 shadow-xs">
          <h2 className="flex items-center gap-2 font-semibold text-foreground"><Upload className="size-5" />กู้คืนข้อมูล</h2>
          <p className="mt-1 text-sm text-muted-foreground">ข้อมูลปัจจุบันทั้งหมดจะถูกแทนที่ด้วยข้อมูลในไฟล์</p>
          <input ref={input} type="file" accept="application/json,.json" className="sr-only" aria-label="เลือกไฟล์สำรอง"
            onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = "" }} />
          <Button className="mt-4" variant="outline" disabled={busy} onClick={() => input.current?.click()}><Upload className="size-4" />กู้คืนจากไฟล์</Button>
        </section>
      </div>
      <p className="mt-6 flex items-start gap-2 rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
        <ShieldAlert className="mt-0.5 size-4 shrink-0" />ไฟล์สำรองมีข้อมูลส่วนบุคคลและรหัสผ่านที่เข้ารหัสแล้ว เก็บไว้ในที่ปลอดภัยเท่านั้น
      </p>
      <ConfirmDialog
        open={!!file} onOpenChange={(o) => { if (!o) setFile(null) }}
        title="กู้คืนข้อมูลจากไฟล์นี้?"
        description={`${file?.name ?? ""} — ข้อมูลปัจจุบันทั้งหมดจะถูกแทนที่ด้วยข้อมูลในไฟล์ และทุกคนต้องเข้าสู่ระบบใหม่`}
        confirmLabel="กู้คืน" destructive onConfirm={restore}
      />
    </>
  )
}
```

  Check the `ConfirmDialog` props in `components/app/confirm-dialog.tsx` before relying on them. In particular, check how it surfaces an error thrown from `onConfirm` (selection-panel's `Row` throws to keep the dialog open). If it does not toast errors itself, wrap the body of `restore` in a try/catch that calls `toast.error(e.message)` and rethrows. In `admin-shell.tsx` NAV, add `{ href: "/admin/backup", label: "สำรองข้อมูล", icon: DatabaseBackup }` after the users entry, and import `DatabaseBackup`.

- [ ] **Step 6: Run `npm test && npm run lint && npm run build`.** Expected: all pass.

- [ ] **Step 7: Commit** with `feat: backup and restore all data from the Recruitment UI`.

---

### Task 7: Dashboard — new-this-month card and applicants-by-job chart

**Files:**
- Create: `frontend/my-app/lib/dashboard.ts`, `frontend/my-app/lib/dashboard.test.ts`
- Create: `frontend/my-app/components/admin/dashboard/applicants-by-job.tsx`
- Modify: `frontend/my-app/app/admin/page.tsx`

**Interfaces:**
- Produces: `countThisMonth(apps: Application[], now?: Date): number` and `applicantsByJob(apps: Application[]): { job_id: number; title: string; count: number }[]`, sorted by count descending, then title.

- [ ] **Step 0:** Invoke the `dataviz` skill before writing the chart component.

- [ ] **Step 1: Write the failing test** `lib/dashboard.test.ts`:

```ts
import { test } from "node:test"
import assert from "node:assert/strict"
import { applicantsByJob, countThisMonth } from "./dashboard.ts"
import type { Application } from "./types.ts"

const app = (id: number, job: number, title: string, date: string): Application => ({
  application_id: id, user_id: id, job_id: job, apply_date: date, status: "pending", note: "", job_title: title,
})

test("countThisMonth counts only the current calendar month", () => {
  const apps = [app(1, 1, "A", "2026-10-01T08:00:00Z"), app(2, 1, "A", "2026-10-12T08:00:00Z"), app(3, 1, "A", "2026-09-30T08:00:00Z")]
  assert.equal(countThisMonth(apps, new Date(2026, 9, 12)), 2)
})

test("applicantsByJob groups and sorts by count", () => {
  const apps = [app(1, 1, "A", ""), app(2, 2, "B", ""), app(3, 2, "B", "")]
  assert.deepEqual(applicantsByJob(apps), [{ job_id: 2, title: "B", count: 2 }, { job_id: 1, title: "A", count: 1 }])
})
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL (module missing).

- [ ] **Step 3: Implement** `lib/dashboard.ts`:

```ts
import type { Application } from "./types.ts"
import { localToday } from "./job-closed.ts"

/** applications whose apply_date falls in the current local calendar month */
export function countThisMonth(apps: Application[], now = new Date()): number {
  const month = localToday(now).slice(0, 7)
  return apps.filter((a) => a.apply_date.slice(0, 7) === month).length
}

export function applicantsByJob(apps: Application[]): { job_id: number; title: string; count: number }[] {
  const m = new Map<number, { job_id: number; title: string; count: number }>()
  for (const a of apps) {
    const row = m.get(a.job_id) ?? { job_id: a.job_id, title: a.job_title ?? `#${a.job_id}`, count: 0 }
    row.count++
    m.set(a.job_id, row)
  }
  return [...m.values()].sort((x, y) => y.count - x.count || x.title.localeCompare(y.title, "th"))
}
```

  If `lib/job-closed.ts` imports anything that breaks under `node --test`, copy the 2-line `localToday` locally instead.

- [ ] **Step 4: Implement** `components/admin/dashboard/applicants-by-job.tsx`. It is a horizontal bar list in pure CSS, one colour (`bg-indigo-500`), with the label on the left, the bar, and the tabular-nums count on the right. Bar width is `count / max * 100%`. Each row links to `/admin/jobs/{job_id}`. When the list is empty, show the "ยังไม่มีใบสมัคร" text. Follow the `dataviz` skill for spacing, contrast, and an accessible label: `role="img"` or a list with `aria-label` per row, e.g. `${title} ${count} คน`.

  In `app/admin/page.tsx`:
  - Import `CalendarPlus`, `countThisMonth`, `applicantsByJob`, and `ApplicantsByJob`.
  - Change the grid to `grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-5`.
  - After "ผู้สมัครทั้งหมด", add `<StatCard label="ผู้สมัครใหม่เดือนนี้" value={countThisMonth(apps)} icon={CalendarPlus} />`.
  - After the "สถานะการสมัคร" section, add:

```tsx
<section className={`${card} mt-6 p-5`}>
  <h2 className="mb-4 font-semibold text-foreground">ผู้สมัครแยกตามตำแหน่งงาน</h2>
  <ApplicantsByJob rows={applicantsByJob(apps)} />
</section>
```

- [ ] **Step 5: Run `npm test && npm run lint && npm run build`.** Expected: all pass.

- [ ] **Step 6: Commit** with `feat(dashboard): new applicants this month and applicants per job`.

---

## Final

After all tasks are done, run the full backend suite and `npm test && npm run lint && npm run build` once more. Then run `graft build` to refresh the context graph and commit `graft/` with `chore: refresh graft`. The whole-branch review uses opus.
