import { apiFetch } from "@/lib/api";
/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useState } from "react";
import * as XLSX from "xlsx";
import {
  Box,
  Typography,
  TextField,
  Button,
  Select,
  MenuItem,
  InputLabel,
  FormControl,
  Table,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
  CircularProgress,
  Alert,
  TablePagination,
} from "@mui/material";
import { useAtomValue } from "jotai";
import { authAtom } from "@/authAtom";
import { getCookie } from "@/utils";

interface FormData {
  programName: string;
  year: string;
  numSessions: number;
  numDays: number;
  dates: Array<{ day: string; date: string }>;
  tableData: Array<{
    fileData: any[];
    batch: string;
    sessions: Array<string[]>;
  }>;
  fileHeaders: string[];
  semester: string;
  phase: string;
}

function Session() {
  const auth = useAtomValue(authAtom);
  const [formData, setFormData] = useState<FormData>({
    programName: auth?.program ?? "",
    year: "fe",
    numSessions: 1,
    numDays: 1,
    dates: [],
    tableData: [],
    fileHeaders: [],
    semester: "",
    phase: "",
  });
  const [errorMessage, setErrorMessage] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(50);

  const SEM_OPTIONS = [
    "Semester 1",
    "Semester 2",
    "Semester 3",
    "Semester 4",
    "Semester 5",
    "Semester 6",
    "Semester 7",
    "Semester 8",
  ];

  useEffect(() => {
    if (auth?.role === "faculty" && auth.program) {
      setFormData((prevData) => ({
        ...prevData,
        programName: auth?.program || "ACT_TECHNICAL",
      }));
    }
  }, [auth]);

  const handleChangePage = (_event: unknown, newPage: number) => {
    setPage(newPage);
  };

  const handleChangeRowsPerPage = (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    setRowsPerPage(parseInt(event.target.value, 10));
    setPage(0);
  };

  const getPaginatedData = () => {
    const startIndex = page * rowsPerPage;
    const endIndex = startIndex + rowsPerPage;
    return formData.tableData.slice(startIndex, endIndex);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target && e.target.files ? e.target.files[0] : null;
    if (!file) return;

    const fileExtension = file.name.split(".").pop()?.toLowerCase() ?? "";
    const reader = new FileReader();

    reader.onload = (event) => {
      try {
        if (fileExtension === "csv") {
          const csvData = (event.target as FileReader).result;
          parseCSV(csvData);
        } else if (["xlsx", "xls"].includes(fileExtension)) {
          const binaryStr = (event.target as FileReader).result;
          if (binaryStr instanceof ArrayBuffer) {
            parseExcel(binaryStr);
          } else {
            throw new Error("Failed to read Excel file.");
          }
        } else {
          throw new Error(
            "Invalid file type. Please upload a CSV or Excel file."
          );
        }
      } catch (error: any) {
        setErrorMessage(error.message);
      }
    };

    if (["xlsx", "xls"].includes(fileExtension)) {
      reader.readAsArrayBuffer(file);
    } else {
      reader.readAsText(file);
    }
  };

  const parseCSV = (csvData: any) => {
    const rows = csvData
      .split("\n")
      .map((row: any) => row.split(",").map((cell: string) => cell.trim()));
    const cleanedRows = rows.filter((row: string[]) => row.length > 0);

    if (cleanedRows.length === 0) {
      setErrorMessage("The uploaded CSV file is empty.");
      return;
    }

    setFormData((prevData) => ({
      ...prevData,
      fileHeaders: cleanedRows[0],
      tableData: cleanedRows.slice(1).map((row: string[]) => ({
        fileData: row,
        batch: row[2],
        sessions: [],
      })),
    }));
  };

  const parseExcel = (binaryStr: ArrayBuffer) => {
    const workbook = XLSX.read(binaryStr, { type: "binary" });
    const sheetName = workbook.SheetNames[0];
    const sheetData = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
      header: 1,
    });

    if (sheetData.length === 0) {
      setErrorMessage("The uploaded Excel file is empty.");
      return;
    }

    setFormData((prevData: any) => ({
      ...prevData,
      fileHeaders: sheetData[0],
      tableData: sheetData.slice(1).map((row) => ({
        fileData: row,
        // @ts-expect-error : Type mismatch
        batch: row[2],
        sessions: [],
      })),
    }));
  };

  const generateDateInputs = () => {
    if (formData.numDays <= 0 || formData.numSessions <= 0) {
      setErrorMessage("Please enter valid numbers for days and sessions.");
      return;
    }
    const dateFields = Array.from({ length: formData.numDays }, (_, i) => ({
      day: `Day ${i + 1}`,
      date: "",
    }));
    setFormData((prevData) => ({ ...prevData, dates: dateFields }));
  };

  const handleDateChange = (index: number, value: string) => {
    const updatedDates = [...formData.dates];
    updatedDates[index].date = value;
    setFormData((prevData) => ({ ...prevData, dates: updatedDates }));
  };

  const generateTable = () => {
    if (formData.tableData.length === 0) {
      setErrorMessage("Please upload a file first.");
      return;
    }

    let currentDates = formData.dates;
    if (currentDates.length === 0) {
      const today = new Date().toISOString().split("T")[0];
      currentDates = Array.from({ length: formData.numDays || 1 }, (_, i) => ({
        day: `Day ${i + 1}`,
        date: today,
      }));
    }

    const updatedTableData = formData.tableData.map((row) => ({
      ...row,
      sessions: currentDates.map(() =>
        Array.from({ length: formData.numSessions }, () => "")
      ),
    }));

    setFormData((prevData) => ({
      ...prevData,
      dates: currentDates,
      tableData: updatedTableData,
    }));
    setPage(0); // Reset to first page when generating new table
  };

  const handleAttendanceChange = (
    rowIndex: number,
    dayIndex: number,
    sessionIndex: number,
    value: string
  ) => {
    const actualRowIndex = rowIndex + page * rowsPerPage; // Adjust for pagination
    const updatedTableData = [...formData.tableData];
    updatedTableData[actualRowIndex].sessions[dayIndex][sessionIndex] = value;
    setFormData((prevData) => ({ ...prevData, tableData: updatedTableData }));
  };

  const csrfToken = getCookie("csrftoken");
  const sendDataToApi = async () => {
    const {
      programName,
      year,
      numSessions,
      numDays,
      dates,
      fileHeaders,
      tableData,
      semester,
      phase,
    } = formData;

    if (
      !programName ||
      !year ||
      numSessions <= 0 ||
      numDays <= 0 ||
      tableData.length === 0
    ) {
      setErrorMessage(
        "Please fill in all required fields and upload a valid file."
      );
      return;
    }

    if (dates.length === 0 || dates.some((date) => !date.date)) {
      setErrorMessage("Please enter dates for all days before submitting.");
      return;
    }

    const requestData = {
      program_name: programName,
      year: year,
      num_sessions: numSessions,
      num_days: numDays,
      dates: dates.map((date) => date.date),
      semester: semester,
      phase: phase,
      file_headers: fileHeaders,
      attendance_data: tableData.map((row) => ({
        student_data: [row.fileData[0], row.fileData[1], row.batch],
        sessions: row.sessions,
      })),
    };

    setIsLoading(true);
    setErrorMessage("");

    try {
      const response = await apiFetch(
        "/api/program_coordinator/create-attendance-record/",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRFToken": csrfToken || "",
          },
          credentials: "include",
          body: JSON.stringify(requestData),
        }
      );

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Server error: ${response.status} - ${errorText}`);
      }

      await response.json();
      alert("Data successfully sent to API!");
    } catch (error: any) {
      console.error("Error:", error);
      setErrorMessage(`Failed to send data to API. Error: ${error.message}`);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <Box sx={{ borderBottom: "1px solid #e4e4e7", pb: 2 }}>
        <Typography variant="h6" sx={{ fontWeight: 600, color: "#18181b" }}>
          Session Creation
        </Typography>
        <Typography variant="body2" sx={{ color: "#71717a", mt: 0.25 }}>
          Upload a student sheet and configure session dates to initialize attendance.
        </Typography>
      </Box>

      <Box
        sx={{
          p: 2.5,
          borderRadius: "8px",
          border: "1px solid #e4e4e7",
          bgcolor: "#ffffff",
          display: "flex",
          flexDirection: "column",
          gap: 2.5,
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 2, flexWrap: "wrap" }}>
          <Button
            variant="outlined"
            component="label"
            size="small"
            sx={{
              textTransform: "none",
              borderColor: "#d4d4d8",
              color: "#18181b",
              fontWeight: 500,
              px: 2.5,
              py: 0.85,
              "&:hover": { bgcolor: "#f4f4f5", borderColor: "#a1a1aa" },
            }}
          >
            Upload Student Sheet (.csv / .xlsx)
            <input
              type="file"
              hidden
              onChange={handleFileUpload}
              accept=".csv,.xlsx,.xls"
            />
          </Button>
          {formData.tableData.length > 0 && (
            <Typography variant="body2" sx={{ color: "#15803d", fontWeight: 500 }}>
              {formData.tableData.length} students loaded
            </Typography>
          )}
        </Box>

        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", md: "repeat(3, 1fr)" },
            gap: 2,
          }}
        >
          <FormControl fullWidth size="small">
            <InputLabel>Year</InputLabel>
            <Select
              value={formData.year}
              onChange={(e) => setFormData({ ...formData, year: e.target.value })}
              label="Year"
            >
              <MenuItem value="fe">First Year</MenuItem>
              <MenuItem value="se">Second Year</MenuItem>
              <MenuItem value="te">Third Year</MenuItem>
              <MenuItem value="be">Final Year</MenuItem>
            </Select>
          </FormControl>

          <FormControl fullWidth size="small">
            <InputLabel>Phase</InputLabel>
            <Select
              value={formData.phase}
              onChange={(e) =>
                setFormData({ ...formData, phase: e.target.value })
              }
              label="Phase"
            >
              <MenuItem value="Phase 1">Phase I</MenuItem>
              <MenuItem value="Phase 2">Phase II</MenuItem>
              <MenuItem value="Phase 3">Phase III</MenuItem>
              <MenuItem value="Not Applicable">Not Applicable</MenuItem>
            </Select>
          </FormControl>

          <FormControl fullWidth size="small">
            <InputLabel>Semester</InputLabel>
            <Select
              value={formData.semester}
              onChange={(e) =>
                setFormData({ ...formData, semester: e.target.value })
              }
              label="Semester"
            >
              {SEM_OPTIONS.map((sem) => (
                <MenuItem key={sem} value={sem}>{sem}</MenuItem>
              ))}
            </Select>
          </FormControl>

          <TextField
            label="Number of Days"
            type="number"
            size="small"
            fullWidth
            value={formData.numDays}
            onChange={(e) =>
              setFormData({
                ...formData,
                numDays: Math.max(Number(e.target.value), 1),
              })
            }
          />

          <TextField
            label="Sessions per Day"
            type="number"
            size="small"
            fullWidth
            value={formData.numSessions}
            onChange={(e) =>
              setFormData({
                ...formData,
                numSessions: Math.max(Number(e.target.value), 1),
              })
            }
          />

          <Box sx={{ display: "flex", alignItems: "center" }}>
            <Button
              variant="outlined"
              fullWidth
              onClick={generateDateInputs}
              sx={{
                textTransform: "none",
                borderColor: "#d4d4d8",
                color: "#18181b",
                fontWeight: 500,
                height: "40px",
                "&:hover": { bgcolor: "#f4f4f5", borderColor: "#a1a1aa" },
              }}
            >
              Generate Date Inputs
            </Button>
          </Box>
        </Box>
      </Box>

      {formData.dates.length > 0 && (
        <Box
          sx={{
            p: 2.5,
            borderRadius: "8px",
            border: "1px solid #e4e4e7",
            bgcolor: "#ffffff",
            display: "flex",
            flexDirection: "column",
            gap: 2,
          }}
        >
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", md: "repeat(3, 1fr)" },
              gap: 2,
            }}
          >
            {formData.dates.map((date, index) => (
              <TextField
                key={index}
                label={`Day ${index + 1} Date`}
                type="date"
                size="small"
                fullWidth
                InputLabelProps={{ shrink: true }}
                value={date.date}
                onChange={(e) => handleDateChange(index, e.target.value)}
              />
            ))}
          </Box>

          <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
            <Button
              variant="contained"
              onClick={generateTable}
              sx={{
                textTransform: "none",
                bgcolor: "#153f74",
                boxShadow: "none",
                fontWeight: 500,
                px: 3,
                "&:hover": { bgcolor: "#10325d", boxShadow: "none" },
              }}
            >
              Generate Preview Table
            </Button>
          </Box>
        </Box>
      )}

      {formData.tableData.length > 0 && (
        <Box
          sx={{
            width: "100%",
            overflow: "auto",
            border: "1px solid #e4e4e7",
            borderRadius: "8px",
            bgcolor: "#ffffff",
          }}
        >
          <Table size="small">
            <TableHead sx={{ bgcolor: "#fafafa" }}>
              <TableRow>
                {["Program", "Name", "Year", "UID", "Batch", "Phase"]
                  .concat(
                    formData.dates
                      .map((date) =>
                        Array.from(
                          { length: formData.numSessions },
                          (_, sessionIndex) =>
                            `${date.date} - Session ${sessionIndex + 1}`
                        )
                      )
                      .flat()
                  )
                  .map((header, index) => (
                    <TableCell
                      key={index}
                      sx={{ fontWeight: 600, color: "#3f3f46", whiteSpace: "nowrap" }}
                    >
                      {header}
                    </TableCell>
                  ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {getPaginatedData().map((row, rowIndex) => (
                <TableRow key={rowIndex}>
                  <TableCell>{formData.programName}</TableCell>
                  <TableCell>{row.fileData[1]}</TableCell>
                  <TableCell sx={{ textTransform: "uppercase" }}>{formData.year}</TableCell>
                  <TableCell sx={{ fontFamily: "monospace", fontSize: "12px" }}>{row.fileData[0]}</TableCell>
                  <TableCell>{row.batch}</TableCell>
                  <TableCell>{formData.phase}</TableCell>
                  {row.sessions.map((sessionsForDay, dayIndex) =>
                    sessionsForDay.map((session, sessionIndex) => (
                      <TableCell key={`${dayIndex}-${sessionIndex}`}>
                        <TextField
                          value={session}
                          onChange={(e) =>
                            handleAttendanceChange(
                              rowIndex,
                              dayIndex,
                              sessionIndex,
                              e.target.value
                            )
                          }
                          size="small"
                          variant="outlined"
                        />
                      </TableCell>
                    ))
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <TablePagination
            component="div"
            count={formData.tableData.length}
            page={page}
            onPageChange={handleChangePage}
            rowsPerPage={rowsPerPage}
            onRowsPerPageChange={handleChangeRowsPerPage}
            rowsPerPageOptions={[50, 100, 200]}
          />
        </Box>
      )}

      {errorMessage && (
        <Alert severity="error">
          {errorMessage}
        </Alert>
      )}

      <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
        <Button
          variant="contained"
          onClick={sendDataToApi}
          disabled={isLoading}
          sx={{
            textTransform: "none",
            bgcolor: "#153f74",
            boxShadow: "none",
            fontWeight: 500,
            px: 3.5,
            py: 1,
            "&:hover": { bgcolor: "#10325d", boxShadow: "none" },
          }}
        >
          {isLoading ? <CircularProgress size={20} color="inherit" /> : "Create Session Record"}
        </Button>
      </Box>
    </Box>
  );
}

export default Session;
