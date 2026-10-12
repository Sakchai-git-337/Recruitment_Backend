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
      toast.error("ไฟล์สำรองข้อมูลไม่ถูกต้อง")
      throw new Error("ไฟล์สำรองข้อมูลไม่ถูกต้อง")
    }
    try {
      await api("/admin/restore", { method: "POST", body })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "กู้คืนข้อมูลไม่สำเร็จ")
      throw e
    }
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
