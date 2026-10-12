import type { Application } from "./types.ts"
import { localToday } from "./job-closed.ts"

/** applications whose apply_date falls in the current local calendar month */
export function countThisMonth(apps: Application[], now = new Date()): number {
  const month = localToday(now).slice(0, 7)
  return apps.filter((a) => localToday(new Date(a.apply_date)).slice(0, 7) === month).length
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
