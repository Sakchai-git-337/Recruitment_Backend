package handlers

import (
	"context"
	"errors"
	"net/http"

	"backend/database"
	"backend/httperr"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
)

var stageLabel = map[string]string{"screening": "คัดกรอง", "interview": "สัมภาษณ์", "probation": "ทดลองงาน"}

// checkStage responds and returns false unless the application exists and its status is want.
func checkStage(c *gin.Context, appID int, want string) bool {
	var status string
	err := database.DB.QueryRow(context.Background(), `SELECT status FROM applications WHERE application_id = $1`, appID).Scan(&status)
	if errors.Is(err, pgx.ErrNoRows) {
		httperr.Respond(c, http.StatusNotFound, "ไม่พบใบสมัคร")
		return false
	}
	if err != nil {
		httperr.RespondDB(c, err)
		return false
	}
	if status != want {
		httperr.Respond(c, http.StatusBadRequest, "ใบสมัครต้องอยู่ในสถานะ “"+stageLabel[want]+"” จึงจะจัดการส่วนนี้ได้")
		return false
	}
	return true
}

// checkRecordStage looks up a stage record's application, then checkStage. table/col are constants from callers.
func checkRecordStage(c *gin.Context, table, col string, id int, want string) bool {
	var appID int
	err := database.DB.QueryRow(context.Background(), `SELECT application_id FROM `+table+` WHERE `+col+` = $1`, id).Scan(&appID)
	if errors.Is(err, pgx.ErrNoRows) {
		httperr.Respond(c, http.StatusNotFound, "ไม่พบข้อมูล")
		return false
	}
	if err != nil {
		httperr.RespondDB(c, err)
		return false
	}
	return checkStage(c, appID, want)
}
