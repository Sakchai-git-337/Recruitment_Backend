package models

type WorkTest struct {
	TestID        int    `json:"test_id"`
	ApplicationID int    `json:"application_id"`
	AssignedBy    int    `json:"assigned_by"`
	TestDate      string `json:"test_date"`
	TestTime      string `json:"test_time"`
	TestResult    string `json:"test_result"`
	TestNote      string `json:"test_note"`
}
