package handlers

import (
	"context"
	"encoding/json"
	"errors"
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
	// ponytail: the whole file (documents inlined as hex) is held in memory; stream the restore if backups outgrow 1 GB
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 1<<30)
	var in struct {
		Version int                        `json:"version"`
		Tables  map[string]json.RawMessage `json:"tables"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			httperr.Respond(c, http.StatusRequestEntityTooLarge, "ไฟล์สำรองมีขนาดใหญ่เกินกว่าที่ระบบรับได้ (สูงสุด 1 GB)")
			return
		}
		httperr.Respond(c, http.StatusBadRequest, "ไฟล์สำรองข้อมูลไม่ถูกต้อง")
		return
	}
	if in.Version != backupVersion {
		httperr.Respond(c, http.StatusBadRequest, "ไฟล์สำรองข้อมูลไม่ถูกต้อง")
		return
	}
	known := map[string]bool{}
	for _, t := range backupTables {
		known[t.name] = true
		if _, ok := in.Tables[t.name]; !ok {
			httperr.Respond(c, http.StatusBadRequest, "ไฟล์สำรองข้อมูลไม่ถูกต้อง")
			return
		}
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
