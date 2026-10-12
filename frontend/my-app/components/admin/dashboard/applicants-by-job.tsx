import Link from "next/link"

type Row = { job_id: number; title: string; count: number }

export function ApplicantsByJob({ rows }: { rows: Row[] }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">ยังไม่มีใบสมัคร</p>
  const max = Math.max(...rows.map((r) => r.count))
  return (
    <ul className="space-y-1">
      {rows.map((r) => (
        <li key={r.job_id}>
          <Link
            href={`/admin/jobs/${r.job_id}`}
            aria-label={`${r.title} ${r.count} คน`}
            className="flex items-center gap-3 rounded-md px-1 py-1.5 hover:bg-muted/40"
          >
            <span className="w-28 shrink-0 truncate text-sm text-foreground sm:w-48">{r.title}</span>
            <span className="h-3 min-w-0 flex-1" aria-hidden>
              <span className="block h-full rounded-r bg-indigo-500 dark:bg-indigo-400" style={{ width: `${(r.count / max) * 100}%` }} />
            </span>
            <span className="w-8 shrink-0 text-right text-sm tabular-nums text-muted-foreground">{r.count}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
