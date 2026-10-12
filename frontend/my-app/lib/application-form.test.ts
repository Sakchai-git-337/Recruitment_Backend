import { test } from "node:test"
import assert from "node:assert/strict"
import {
  SECTIONS, emptyForm, validateStep, validateAll, firstInvalidStep, isValidNationalId, computeAge, optionLabel, fieldByKey, requirementLines,
  type ApplicationForm,
} from "./application-form.ts"
import { localToday } from "./job-closed.ts"

function validForm(): ApplicationForm {
  const f = emptyForm()
  Object.assign(f, {
    expected_salary: 30000, available_start_date: localToday(new Date(Date.now() + 30 * 864e5)),
    title_th: "นาย", first_name_th: "สมชาย", last_name_th: "ใจดี",
    title_en: "Mr.", first_name_en: "Somchai", last_name_en: "Jaidee", date_of_birth: "1995-05-20",
    present_address: "1 ถ.สุขุมวิท", present_province: "กรุงเทพ", mobile_phone: "0812345678", email: "a@b.co",
    relevant_skills: "Go", has_work_experience: false, years_of_experience: "0",
    pdpa_consent: true, signature_name: "สมชาย ใจดี",
  })
  f.education = [{ level: "bachelor", institute: "มธ.", province: "", year_from: null, year_to: 2560, degree: "วท.บ.", major: "CS", gpa: 3.2 }]
  return f
}

test("emptyForm: fresh copies, defaults per spec", () => {
  const a = emptyForm(), b = emptyForm()
  assert.notEqual(a.education, b.education)
  assert.equal((a.education as unknown[]).length, 1)
  assert.deepEqual((a.languages as { language: string }[]).map((r) => r.language), ["ภาษาอังกฤษ"])
  assert.deepEqual((a.computer_skills as { name: string }[]).map((r) => r.name), ["Microsoft Office", "ERP"])
  assert.equal(a.credit_bureau_normal, true)
  assert.equal(a.has_work_experience, null)
})

test("8 sections in spec order", () => {
  assert.deepEqual(SECTIONS.map((s) => s.id), ["position", "personal", "contact", "family", "education", "skills", "experience", "questions"])
})

test("valid form has no errors; empty form flags required per step", () => {
  assert.deepEqual(validateAll(validForm()), {})
  assert.equal(firstInvalidStep(validForm()), null)
  const e = emptyForm()
  assert.deepEqual(Object.keys(validateStep(1, e)).sort(), ["available_start_date", "expected_salary"])
  assert.deepEqual(Object.keys(validateStep(2, e)).sort(), ["date_of_birth", "first_name_en", "first_name_th", "last_name_en", "last_name_th", "title_en", "title_th"])
  assert.deepEqual(Object.keys(validateStep(3, e)).sort(), ["email", "mobile_phone", "present_address", "present_province"])
  assert.deepEqual(Object.keys(validateStep(4, e)), [])
  assert.ok(validateStep(5, e)["education.0.institute"])
  assert.deepEqual(Object.keys(validateStep(6, e)), ["relevant_skills"])
  assert.deepEqual(Object.keys(validateStep(7, e)).sort(), ["has_work_experience", "years_of_experience"])
  assert.deepEqual(Object.keys(validateStep(8, e)).sort(), ["pdpa_consent", "signature_name"])
  assert.equal(firstInvalidStep(e), 1)
})

test("education needs at least one row", () => {
  const f = validForm()
  f.education = []
  assert.ok(validateStep(5, f).education)
  assert.equal(firstInvalidStep(f), 5)
})

test("education row: gpa range and enum", () => {
  const f = validForm()
  ;(f.education as Record<string, unknown>[])[0].gpa = 4.5
  assert.ok(validateStep(5, f)["education.0.gpa"])
  ;(f.education as Record<string, unknown>[])[0].gpa = 3
  ;(f.education as Record<string, unknown>[])[0].level = "phd"
  assert.ok(validateStep(5, f)["education.0.level"])
})

test("expected salary must be > 0", () => {
  const f = validForm()
  f.expected_salary = 0
  assert.ok(validateStep(1, f).expected_salary)
  f.expected_salary = -5
  assert.ok(validateStep(1, f).expected_salary)
})

test("dates must be real calendar dates", () => {
  const f = validForm()
  f.date_of_birth = "1995-02-30"
  assert.ok(validateStep(2, f).date_of_birth)
  f.date_of_birth = "20/05/1995"
  assert.ok(validateStep(2, f).date_of_birth)
})

test("national id: optional, 13 digits, checksum", () => {
  assert.equal(isValidNationalId("1101700230678"), true)
  assert.equal(isValidNationalId("1101700230674"), false)
  assert.equal(isValidNationalId("123"), false)
  const f = validForm()
  assert.deepEqual(validateStep(2, f), {})
  f.national_id = "1101700230674"
  assert.ok(validateStep(2, f).national_id)
  f.national_id = "1101700230678"
  assert.deepEqual(validateStep(2, f), {})
})

test("mobile phone 9-10 digits; email format", () => {
  const f = validForm()
  for (const bad of ["12345678", "08123456789", "08x1234567"]) {
    f.mobile_phone = bad
    assert.ok(validateStep(3, f).mobile_phone, bad)
  }
  for (const ok of ["021234567", "0812345678", "081-234-5678"]) {
    f.mobile_phone = ok
    assert.equal(validateStep(3, f).mobile_phone, undefined, ok)
  }
  f.email = "nope"
  assert.ok(validateStep(3, f).email)
})

test("showIf: hidden fields are not validated, shown ones are", () => {
  const f = validForm()
  f.work_upcountry = "region"
  assert.equal(validateStep(1, f).work_upcountry_region, undefined) // optional even when shown
  f.work_upcountry = "no"
  f.work_upcountry_region = "x"
  assert.deepEqual(validateStep(1, f), {})
  f.has_work_experience = true
  assert.deepEqual(validateStep(7, f), {})
  ;(f.current_job as Record<string, unknown>).salary_current = "abc"
  assert.ok(validateStep(7, f)["current_job.salary_current"])
  f.has_work_experience = false
  assert.deepEqual(validateStep(7, f), {}) // current_job hidden
  assert.equal(fieldByKey("spouse_name")?.showIf?.({ marital_status: "married" }), true)
  assert.equal(fieldByKey("spouse_name")?.showIf?.({ marital_status: "single" }), false)
})

test("years of experience: required number, typed as text", () => {
  const f = validForm()
  f.years_of_experience = "2.5"
  assert.equal(validateStep(7, f).years_of_experience, undefined)
  f.years_of_experience = "2 ปี"
  assert.ok(validateStep(7, f).years_of_experience)
  f.years_of_experience = ""
  assert.ok(validateStep(7, f).years_of_experience)
})

test("no work experience: years locked, employment records hidden", () => {
  assert.equal(fieldByKey("years_of_experience")?.disabledIf?.({ has_work_experience: false }), true)
  assert.equal(fieldByKey("years_of_experience")?.disabledIf?.({ has_work_experience: true }), false)
  assert.equal(fieldByKey("employment_records")?.showIf?.({ has_work_experience: false }), false)
  assert.equal(fieldByKey("employment_records")?.showIf?.({ has_work_experience: true }), true)
})

test("names: thai field thai-only, english field A-Z only; institute letters only", () => {
  const f = validForm()
  f.first_name_th = "jasmin"
  f.last_name_en = "ใจดี"
  ;(f.education as { institute: string }[])[0].institute = "123123123"
  const e = validateAll(f)
  assert.ok(e.first_name_th)
  assert.ok(e.last_name_en)
  assert.ok(e["education.0.institute"])
})

test("signature must equal first + last name, whitespace-insensitive", () => {
  const f = validForm()
  f.signature_name = "สมชายใจดี"
  assert.equal(validateStep(8, f).signature_name, undefined)
  f.signature_name = "  สมชาย   ใจดี "
  assert.equal(validateStep(8, f).signature_name, undefined)
  f.signature_name = "สมหญิง ใจดี"
  assert.ok(validateStep(8, f).signature_name)
})

test("pdpa consent must be exactly true", () => {
  const f = validForm()
  f.pdpa_consent = false
  assert.ok(validateStep(8, f).pdpa_consent)
  f.pdpa_consent = true
  assert.equal(validateStep(8, f).pdpa_consent, undefined)
})

test("helpers: age, option label", () => {
  assert.equal(computeAge("2000-06-15", new Date("2026-06-14T12:00")), 25)
  assert.equal(computeAge("2000-06-15", new Date("2026-06-15T12:00")), 26)
  assert.equal(computeAge(""), null)
  assert.equal(optionLabel(fieldByKey("marital_status")!, "married"), "สมรส")
  assert.equal(optionLabel(fieldByKey("title_th")!, "นาย"), "นาย")
})

test("date_of_birth year must be 1900..current year (CE)", () => {
  const f = validForm()
  for (const bad of ["2538-05-20", "1899-12-31", `${new Date().getFullYear() + 1}-01-01`]) {
    f.date_of_birth = bad
    assert.equal(validateStep(2, f).date_of_birth, "ปีเกิดต้องเป็น ค.ศ.")
  }
  f.date_of_birth = "1995-05-20"
  assert.equal(validateStep(2, f).date_of_birth, undefined)
})

test("social_security_hospital only shows with social security", () => {
  const f = fieldByKey("social_security_hospital")!
  assert.equal(f.showIf?.({ social_security: "has" }), true)
  assert.equal(f.showIf?.({ social_security: "none_or_expired" }), false)
})

test("postcode: optional, 5 digits when filled (present + parents)", () => {
  const f = validForm()
  for (const k of ["present_postcode", "parents_postcode"]) {
    assert.deepEqual(Object.keys(validateAll({ ...f, [k]: "10110" })), [])
    assert.deepEqual(Object.keys(validateAll({ ...f, [k]: "" })), [])
    for (const bad of ["1011", "101100", "10a10"]) assert.deepEqual(Object.keys(validateAll({ ...f, [k]: bad })), [k])
  }
})

test("living at the parents' house hides the parents' address fields", () => {
  for (const k of ["parents_address", "parents_subdistrict", "parents_district", "parents_province", "parents_postcode"]) {
    assert.equal(fieldByKey(k)?.showIf?.({ residence_type: "parents" }), false, k)
    assert.equal(fieldByKey(k)?.showIf?.({ residence_type: "rental" }), true, k)
  }
})

test("start date can't be in the past; birth/issue dates can't be in the future", () => {
  const f = validForm()
  f.available_start_date = localToday(new Date(Date.now() - 864e5))
  assert.ok(validateStep(1, f).available_start_date)
  f.available_start_date = localToday()
  assert.equal(validateStep(1, f).available_start_date, undefined)
  f.id_issue_date = localToday(new Date(Date.now() + 864e5))
  assert.ok(validateStep(2, f).id_issue_date)
})

test("letters-only and phone fields reject the wrong kind of input", () => {
  const f = validForm()
  Object.assign(f, { religion: "พุทธ", nationality: "ไทย", nickname: "Ann", home_phone: "02-123-4567", father_name: "นายสมชาย ใจดี" })
  assert.deepEqual(validateStep(2, f), {})
  f.religion = "123"
  f.nickname = "ann99"
  assert.ok(validateStep(2, f).religion)
  assert.ok(validateStep(2, f).nickname)
  f.home_phone = "02-12"
  assert.ok(validateStep(3, f).home_phone)
  f.father_name = "007"
  assert.ok(validateStep(4, f).father_name)
})

test("job requirements: minimum age, experience and education", () => {
  const f = validForm() // born 1995-05-20, bachelor
  const now = new Date()
  const age = computeAge("1995-05-20", now)!
  assert.ok(validateStep(2, f, { min_age: age + 1 }).date_of_birth?.includes(`${age + 1} ปีขึ้นไป`))
  assert.equal(validateStep(2, f, { min_age: age }).date_of_birth, undefined)
  f.years_of_experience = "1"
  assert.ok(validateStep(7, f, { min_experience_years: 2 }).years_of_experience)
  f.years_of_experience = "2"
  assert.equal(validateStep(7, f, { min_experience_years: 2 }).years_of_experience, undefined)
  assert.ok(validateStep(5, f, { min_education: "master_or_higher" }).education)
  assert.equal(validateStep(5, f, { min_education: "bachelor" }).education, undefined)
  assert.equal(validateStep(5, f, { min_education: "vocational_cert" }).education, undefined)
  assert.deepEqual(requirementLines({ min_age: 22, min_experience_years: 2, min_education: "bachelor" }),
    ["อายุ 22 ปีขึ้นไป", "ประสบการณ์ทำงาน 2 ปีขึ้นไป", "วุฒิการศึกษา ปริญญาตรี ขึ้นไป"])
  assert.ok(validateStep(2, f, { max_age: age - 1 }).date_of_birth?.includes(`ไม่เกิน ${age - 1} ปี`))
  assert.equal(validateStep(2, f, { max_age: age }).date_of_birth, undefined)
  assert.deepEqual(requirementLines({ min_age: 18, max_age: 45 }), ["อายุ 18-45 ปี"])
  assert.deepEqual(requirementLines({ max_age: 45 }), ["อายุไม่เกิน 45 ปี"])
})
