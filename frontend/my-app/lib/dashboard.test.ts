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
