package tests

import (
	"bytes"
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
	noHR := map[string]any{"version": 1, "tables": map[string]any{
		"users": []any{}, "jobs": []any{}, "applications": []any{}, "application_forms": []any{},
		"application_documents": []any{}, "screenings": []any{}, "interviews": []any{}, "work_tests": []any{},
	}}
	if w := doJSON(t, r, "POST", "/admin/restore", hr, noHR); w.Code != 400 {
		t.Fatalf("no recruitment user: %d", w.Code)
	}
	partial := map[string]any{}
	for k, v := range snap["tables"].(map[string]any) {
		if k != "work_tests" {
			partial[k] = v
		}
	}
	if w := doJSON(t, r, "POST", "/admin/restore", hr, map[string]any{"version": 1, "tables": partial}); w.Code != 400 {
		t.Fatalf("missing table key: %d", w.Code)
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

func TestBackupRestoreDocuments(t *testing.T) {
	e := newFormEnv(t)
	if w := submit(t, e.r, e.ta, e.job, validForm(), goodFiles()); w.Code != 201 {
		t.Fatal(w.Code, w.Body.String())
	}
	var docs []struct {
		DocumentID int `json:"document_id"`
	}
	var app []struct {
		ApplicationID int `json:"application_id"`
	}
	dec(t, doJSON(t, e.r, "GET", "/applications", e.hr, nil).Body.Bytes(), &app)
	dec(t, doJSON(t, e.r, "GET", fmt.Sprintf("/applications/%d/documents", app[0].ApplicationID), e.hr, nil).Body.Bytes(), &docs)
	if len(docs) != 4 {
		t.Fatalf("docs: %d", len(docs))
	}
	before := map[int][]byte{}
	for _, d := range docs {
		before[d.DocumentID] = doJSON(t, e.r, "GET", fmt.Sprintf("/documents/%d", d.DocumentID), e.hr, nil).Body.Bytes()
	}
	var snap map[string]any
	json.Unmarshal(doJSON(t, e.r, "GET", "/admin/backup", e.hr, nil).Body.Bytes(), &snap)
	if w := doJSON(t, e.r, "POST", "/admin/restore", e.hr, snap); w.Code != 200 {
		t.Fatalf("restore: %d %s", w.Code, w.Body.String())
	}
	hr := loginToken(t, e.r, "hr@t.com", "pw")
	for id, want := range before {
		if got := doJSON(t, e.r, "GET", fmt.Sprintf("/documents/%d", id), hr, nil).Body.Bytes(); !bytes.Equal(got, want) || len(got) == 0 {
			t.Fatalf("document %d changed", id)
		}
	}
	if count(t, "application_forms") != 1 {
		t.Fatal("form lost")
	}
}
