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
