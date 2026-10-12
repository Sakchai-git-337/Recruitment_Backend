"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { CalendarClock, ClipboardCheck, FileText, Folder, Inbox, Lock, Search } from "lucide-react"
import { api } from "@/lib/api"
import { nextWorkTest } from "@/lib/appointments"
import { formatDate } from "@/lib/format"
import { localToday, showClosedNotice } from "@/lib/job-closed"
import { APP_STATUSES, APP_STATUS_LABEL, type AppStatus, type Application, type Interview, type WorkTest } from "@/lib/types"
import { cn } from "@/lib/utils"
import { PublicShell } from "@/components/app/public-shell"
import { RequireRole } from "@/components/app/require-role"
import { PageHeader } from "@/components/app/page-header"
import { EmptyState } from "@/components/app/empty-state"
import { ErrorState, LoadingState } from "@/components/app/states"
import { StatusBadge } from "@/components/app/status-badge"
import { StatusStepper } from "@/components/app/status-stepper"
import { Button } from "@/components/ui/button"
import { DocumentsDialog, FormDialog } from "@/components/public/application-dialogs"

function nextInterview(appId: number, interviews: Interview[]): Interview | undefined {
  const t = localToday()
  return interviews
    .filter((i) => i.application_id === appId && i.status === "scheduled" && i.interview_date.slice(0, 10) >= t)
    .sort((a, b) => (a.interview_date + a.interview_time).localeCompare(b.interview_date + b.interview_time))[0]
}

function Content() {
  const [data, setData] = useState<{ apps: Application[]; interviews: Interview[]; workTests: WorkTest[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState<Application | null>(null)
  const [docs, setDocs] = useState<Application | null>(null)
  const [status, setStatus] = useState<AppStatus | "all">("all")

  const fetchAll = () => Promise.all([api<Application[]>("/applications"), api<Interview[]>("/interviews"), api<WorkTest[]>("/work-tests")]).then(([apps, interviews, workTests]) => ({ apps, interviews, workTests }))
  const retry = useCallback(() => {
    setError(null)
    setData(null)
    fetchAll().then(setData).catch((e: Error) => setError(e.message))
  }, [])
  useEffect(() => {
    fetchAll().then(setData).catch((e: Error) => setError(e.message))
  }, [])
  // silent refresh when the tab regains focus/visibility so HR status changes show up; failures keep the current data
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") fetchAll().then(setData).catch(() => {})
    }
    document.addEventListener("visibilitychange", refresh)
    window.addEventListener("focus", refresh)
    return () => {
      document.removeEventListener("visibilitychange", refresh)
      window.removeEventListener("focus", refresh)
    }
  }, [])

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
      <PageHeader title="ใบสมัครของฉัน" description="ติดตามสถานะใบสมัครและนัดหมายของคุณ" />
      {error ? (
        <ErrorState message={error} onRetry={retry} />
      ) : !data ? (
        <div className="space-y-4"><LoadingState rows={5} /><LoadingState rows={5} /></div>
      ) : data.apps.length === 0 ? (
        <EmptyState icon={Inbox} title="คุณยังไม่ได้สมัครงาน" text="เลือกตำแหน่งที่สนใจแล้วสมัครได้เลย"
          action={<Button asChild><Link href="/">ดูตำแหน่งงาน</Link></Button>} />
      ) : (
        <>
        <div className="mb-4 flex w-fit max-w-full flex-wrap gap-1 rounded-lg bg-muted p-1" role="tablist" aria-label="กรองตามสถานะ">
          {(["all", ...APP_STATUSES] as const).map((t) => (
            <button
              key={t} type="button" role="tab" aria-selected={status === t} onClick={() => setStatus(t)}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors",
                status === t ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t === "all" ? "ทั้งหมด" : APP_STATUS_LABEL[t]}
              <span className="text-xs text-muted-foreground tabular-nums">{t === "all" ? data.apps.length : data.apps.filter((a) => a.status === t).length}</span>
            </button>
          ))}
        </div>
        {status !== "all" && !data.apps.some((a) => a.status === status) ? (
          <EmptyState icon={Inbox} title={`ไม่มีใบสมัครที่สถานะ "${APP_STATUS_LABEL[status]}"`} text="ลองเลือกสถานะอื่น" />
        ) : (
        <ul className="space-y-4">
          {data.apps.filter((a) => status === "all" || a.status === status).sort((a, b) => b.apply_date.localeCompare(a.apply_date)).map((a) => {
            const iv = a.status === "rejected" || a.status === "passed" ? undefined : nextInterview(a.application_id, data.interviews)
            const wt = a.status === "rejected" || a.status === "passed" ? undefined : nextWorkTest(a.application_id, data.workTests, localToday())
            return (
              <li key={a.application_id} className="rounded-xl border bg-card p-5 shadow-xs sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold tracking-tight text-foreground">
                      <Link href={`/jobs/${a.job_id}`} className="hover:text-indigo-700 dark:hover:text-indigo-300">{a.job_title ?? `ตำแหน่ง #${a.job_id}`}</Link>
                    </h2>
                    <p className="mt-0.5 text-sm text-muted-foreground">สมัครเมื่อ {formatDate(a.apply_date)}</p>
                  </div>
                  <StatusBadge status={a.status} />
                </div>
                <StatusStepper status={a.status} rejectedFrom={a.rejected_from} hasProbation={a.job_has_probation} className="mt-6 mb-1" />
                {a.status === "screening" && (
                  <div className="mt-5 flex items-center gap-3 rounded-lg border border-sky-200 dark:border-sky-500/30 bg-sky-50 dark:bg-sky-500/10 px-4 py-3 text-sm text-sky-900 dark:text-sky-200">
                    <Search className="size-5 shrink-0 text-sky-600 dark:text-sky-400" />
                    <span>อยู่ระหว่างการคัดกรอง เมื่อผ่านจะเข้าสู่การสัมภาษณ์ต่อไป</span>
                  </div>
                )}
                {showClosedNotice(a) && (
                  <div className="mt-5 flex items-center gap-3 rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
                    <Lock className="size-5 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>ปิดรับสมัครแล้ว · ใบสมัครของคุณยังอยู่ระหว่างการพิจารณา</span>
                  </div>
                )}
                {iv && (
                  <div className="mt-5 flex items-center gap-3 rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
                    <CalendarClock className="size-5 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>นัดสัมภาษณ์ <b>{formatDate(iv.interview_date)}</b> เวลา <b>{iv.interview_time.slice(0, 5)} น.</b></span>
                  </div>
                )}
                {wt && (
                  <div className="mt-5 flex items-center gap-3 rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
                    <ClipboardCheck className="size-5 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>นัดทดสอบงาน <b>{formatDate(wt.test_date)}</b> เวลา <b>{wt.test_time.slice(0, 5)} น.</b></span>
                  </div>
                )}
                <div className="mt-5 flex flex-wrap gap-2 border-t pt-4">
                  <Button variant="outline" size="sm" onClick={() => setForm(a)}><FileText /> ดูใบสมัคร</Button>
                  <Button variant="outline" size="sm" onClick={() => setDocs(a)}><Folder /> เอกสาร</Button>
                </div>
              </li>
            )
          })}
        </ul>
        )}
        </>
      )}
      <FormDialog app={form} onClose={() => setForm(null)} />
      <DocumentsDialog app={docs} onClose={() => setDocs(null)} />
    </div>
  )
}

export default function MyApplicationsPage() {
  return (
    <RequireRole role="applicant">
      <PublicShell>
        <Content />
      </PublicShell>
    </RequireRole>
  )
}
