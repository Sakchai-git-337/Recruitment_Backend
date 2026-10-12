package handlers

import (
	"context"
	"fmt"
	"net/http"
	"strconv"

	"backend/database"
	"backend/httperr"
	"backend/middleware"
	"backend/models"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
)

const workTestSelect = `
	SELECT w.test_id, w.application_id, w.assigned_by, w.test_date::text, w.test_time::text, w.test_result, w.test_note
	FROM work_tests w
	JOIN applications a ON a.application_id = w.application_id
`

func scanWorkTest(row pgx.Row, w *models.WorkTest) error {
	return row.Scan(&w.TestID, &w.ApplicationID, &w.AssignedBy, &w.TestDate, &w.TestTime, &w.TestResult, &w.TestNote)
}

func validTestResult(s string) bool {
	return s == "pass" || s == "fail" || s == "pending"
}

func CreateWorkTest(c *gin.Context) {
	var test models.WorkTest

	if err := c.ShouldBindJSON(&test); err != nil {
		httperr.Respond(c, http.StatusBadRequest, "ข้อมูลไม่ถูกต้อง")
		return
	}

	// assigned_by always comes from the token, never the body
	test.AssignedBy = middleware.CurrentUser(c).UserID

	if test.ApplicationID == 0 || test.TestDate == "" || test.TestTime == "" {
		httperr.Respond(c, http.StatusBadRequest, "ต้องระบุ application_id, test_date และ test_time")
		return
	}

	if test.TestResult == "" {
		test.TestResult = "pending"
	}
	if !validTestResult(test.TestResult) {
		httperr.Respond(c, http.StatusBadRequest, "test_result ไม่ถูกต้อง")
		return
	}

	if !checkStage(c, test.ApplicationID, "probation") {
		return
	}

	err := database.DB.QueryRow(
		context.Background(),
		`
		INSERT INTO work_tests (application_id, assigned_by, test_date, test_time, test_result, test_note)
		VALUES ($1, $2, $3::date, $4::time, $5, $6)
		RETURNING test_id
		`,
		test.ApplicationID,
		test.AssignedBy,
		test.TestDate,
		test.TestTime,
		test.TestResult,
		test.TestNote,
	).Scan(&test.TestID)

	if err != nil {
		httperr.RespondDB(c, err)
		return
	}

	c.JSON(http.StatusCreated, test)
}

func GetWorkTests(c *gin.Context) {
	query := workTestSelect + " WHERE 1=1"
	args := []any{}
	add := func(col string, val any) {
		args = append(args, val)
		query += fmt.Sprintf(" AND %s = $%d", col, len(args))
	}

	if v := c.Query("application_id"); v != "" {
		n, err := strconv.ParseInt(v, 10, 32)
		if err != nil {
			httperr.Respond(c, http.StatusBadRequest, "application_id ไม่ถูกต้อง")
			return
		}
		add("w.application_id", n)
	}

	hr := middleware.IsHR(c)
	if !hr {
		add("a.user_id", middleware.CurrentUser(c).UserID)
	}

	rows, err := database.DB.Query(context.Background(), query+" ORDER BY w.test_id", args...)
	if err != nil {
		httperr.RespondDB(c, err)
		return
	}

	defer rows.Close()

	tests := []models.WorkTest{}

	for rows.Next() {
		var test models.WorkTest
		if err := scanWorkTest(rows, &test); err != nil {
			httperr.RespondDB(c, err)
			return
		}
		if !hr {
			test.TestResult, test.TestNote = "", ""
		}
		tests = append(tests, test)
	}

	if err := rows.Err(); err != nil {
		httperr.RespondDB(c, err)
		return
	}

	c.JSON(http.StatusOK, tests)
}

func GetWorkTestByID(c *gin.Context) {
	id, ok := httperr.ParseID(c)
	if !ok {
		return
	}

	var test models.WorkTest

	if err := scanWorkTest(database.DB.QueryRow(context.Background(), workTestSelect+" WHERE w.test_id = $1", id), &test); err != nil {
		httperr.RespondDB(c, err)
		return
	}

	c.JSON(http.StatusOK, test)
}

func UpdateWorkTest(c *gin.Context) {
	id, ok := httperr.ParseID(c)
	if !ok {
		return
	}

	var data struct {
		TestDate   *string `json:"test_date"`
		TestTime   *string `json:"test_time"`
		TestResult *string `json:"test_result"`
		TestNote   *string `json:"test_note"`
	}

	if err := c.ShouldBindJSON(&data); err != nil {
		httperr.Respond(c, http.StatusBadRequest, "ข้อมูลไม่ถูกต้อง")
		return
	}

	if data.TestDate == nil && data.TestTime == nil && data.TestResult == nil && data.TestNote == nil {
		httperr.Respond(c, http.StatusBadRequest, "ต้องระบุ test_date, test_time, test_result หรือ test_note")
		return
	}

	if data.TestResult != nil && !validTestResult(*data.TestResult) {
		httperr.Respond(c, http.StatusBadRequest, "test_result ไม่ถูกต้อง")
		return
	}

	if !checkRecordStage(c, "work_tests", "test_id", id, "probation") {
		return
	}

	result, err := database.DB.Exec(
		context.Background(),
		`
		UPDATE work_tests
		SET test_date = COALESCE($1::date, test_date),
			test_time = COALESCE($2::time, test_time),
			test_result = COALESCE($3, test_result),
			test_note = COALESCE($4, test_note)
		WHERE test_id = $5
		`,
		data.TestDate,
		data.TestTime,
		data.TestResult,
		data.TestNote,
		id,
	)

	if err != nil {
		httperr.RespondDB(c, err)
		return
	}

	if result.RowsAffected() == 0 {
		httperr.Respond(c, http.StatusNotFound, "ไม่พบข้อมูล")
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "Work test updated successfully",
	})
}

func DeleteWorkTest(c *gin.Context) {
	deleteByID(c, "work_tests", "test_id", "Work test deleted successfully", "probation")
}
