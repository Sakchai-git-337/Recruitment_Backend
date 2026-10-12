import type { WorkTest } from "./types.ts"

/** earliest work test for this application dated today or later */
export function nextWorkTest(appId: number, tests: WorkTest[], today: string): WorkTest | undefined {
  return tests
    .filter((w) => w.application_id === appId && w.test_date.slice(0, 10) >= today)
    .sort((a, b) => (a.test_date + a.test_time).localeCompare(b.test_date + b.test_time))[0]
}
