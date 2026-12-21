import { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { apiFetch } from "@/lib/api";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface AttendanceData {
  session: string;
  uid: string;
  name: string;
  program_name: string;
  batch: string;
  year: string;
  present: string;
  late: string;
}

interface BatchSummary {
  batch: string;
  program_name: string;
  year: string;
  totalStudents: number;
  totalPresent: number;
  totalAbsent: number;
  totalLate: number;
  averageAttendance: number;
  sessions: Record<string, { Present: number; Absent: number; Late: number }>;
}

interface PerformanceItem {
  training_type: string;
  semester: string;
  total_marks: number;
  average_marks: number;
  categories: { category_name: string; marks: number }[];
}

interface StudentMarkRow {
  uid: string;
  name: string;
  department: string;
  batch: string;
  performance_summary: PerformanceItem[];
}

const Attendance = () => {
  const [rawAttendance, setRawAttendance] = useState<AttendanceData[]>([]);
  const [selectedProgram, setSelectedProgram] = useState<string>("ALL");
  const [selectedBatch, setSelectedBatch] = useState<string>("ALL");
  const [loadingAtt, setLoadingAtt] = useState<boolean>(true);
  const [attError, setAttError] = useState<string | null>(null);

  // Marks tab state
  const [markStudents, setMarkStudents] = useState<StudentMarkRow[]>([]);
  const [loadingMarks, setLoadingMarks] = useState<boolean>(true);
  const [marksError, setMarksError] = useState<string | null>(null);
  const [selectedTrainingType, setSelectedTrainingType] = useState<string>("ALL");
  const [selectedMarkBatch, setSelectedMarkBatch] = useState<string>("ALL");

  useEffect(() => {
    let cancelled = false;
    setLoadingAtt(true);
    setAttError(null);
    apiFetch("/api/program_coordinator/attendance/attendance_data/", {
      credentials: "include",
    })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to load attendance data.");
        return res.json();
      })
      .then((data: AttendanceData[]) => {
        if (cancelled) return;
        const rows = Array.isArray(data) ? data : [];
        setRawAttendance(rows);
        const progs = Array.from(
          new Set(rows.map((r) => r.program_name).filter(Boolean))
        ).sort();
        if (progs.length > 0) setSelectedProgram(progs[0]);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setAttError(
            err instanceof Error ? err.message : "Failed to load attendance data."
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingAtt(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoadingMarks(true);
    setMarksError(null);
    apiFetch("/api/program_coordinator/student-analytics/?page_size=200", {
      credentials: "include",
    })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to load training marks.");
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        const rows = Array.isArray(data)
          ? data
          : Array.isArray(data?.results)
          ? data.results
          : [];
        setMarkStudents(rows);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setMarksError(
            err instanceof Error ? err.message : "Failed to load training marks."
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingMarks(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const programs = useMemo(
    () =>
      Array.from(
        new Set(rawAttendance.map((r) => r.program_name).filter(Boolean))
      ).sort(),
    [rawAttendance]
  );

  const batches = useMemo(
    () =>
      Array.from(
        new Set(rawAttendance.map((r) => r.batch).filter(Boolean))
      ).sort(),
    [rawAttendance]
  );

  const filteredAttendance = useMemo(
    () =>
      rawAttendance
        .filter(
          (r) => selectedProgram === "ALL" || r.program_name === selectedProgram
        )
        .filter((r) => selectedBatch === "ALL" || r.batch === selectedBatch),
    [rawAttendance, selectedProgram, selectedBatch]
  );

  const sessionDates = useMemo(
    () =>
      Array.from(new Set(filteredAttendance.map((r) => r.session))).sort(
        (a, b) => a.localeCompare(b, undefined, { numeric: true })
      ),
    [filteredAttendance]
  );

  const consolidated = useMemo<BatchSummary[]>(() => {
    const map: Record<string, BatchSummary & { _uids: Set<string> }> = {};
    filteredAttendance.forEach((item) => {
      const key = `${item.batch}__${item.program_name}__${item.year}`;
      if (!map[key]) {
        map[key] = {
          batch: item.batch,
          program_name: item.program_name,
          year: item.year,
          totalStudents: 0,
          totalPresent: 0,
          totalAbsent: 0,
          totalLate: 0,
          averageAttendance: 0,
          sessions: {},
          _uids: new Set(),
        };
      }
      const b = map[key];
      b._uids.add(item.uid);
      if (!b.sessions[item.session]) {
        b.sessions[item.session] = { Present: 0, Absent: 0, Late: 0 };
      }
      // Late is a remark on a Present student — never counted as Absent.
      const isPresent = item.present === "Present";
      if (isPresent) {
        b.sessions[item.session].Present += 1;
        b.totalPresent += 1;
        if (item.late === "Late") {
          b.sessions[item.session].Late += 1;
          b.totalLate += 1;
        }
      } else {
        b.sessions[item.session].Absent += 1;
        b.totalAbsent += 1;
      }
    });

    return Object.values(map).map(({ _uids, ...b }) => {
      const total = b.totalPresent + b.totalAbsent;
      return {
        ...b,
        totalStudents: _uids.size,
        averageAttendance:
          total > 0 ? Number(((b.totalPresent / total) * 100).toFixed(1)) : 0,
      };
    });
  }, [filteredAttendance]);

  // Flatten student marks rows
  const flatMarks = useMemo(() => {
    const rows: {
      uid: string;
      name: string;
      department: string;
      batch: string;
      training_type: string;
      semester: string;
      total_marks: number;
      average_marks: number;
      categories: { category_name: string; marks: number }[];
    }[] = [];
    markStudents.forEach((s) => {
      (s.performance_summary || []).forEach((p) => {
        rows.push({
          uid: s.uid,
          name: s.name === s.uid ? "—" : s.name,
          department: s.department,
          batch: s.batch,
          training_type: p.training_type,
          semester: p.semester,
          total_marks: Number(p.total_marks || 0),
          average_marks: Number(p.average_marks || 0),
          categories: p.categories || [],
        });
      });
    });
    return rows;
  }, [markStudents]);

  const trainingTypes = useMemo(
    () =>
      Array.from(new Set(flatMarks.map((r) => r.training_type).filter(Boolean))).sort(),
    [flatMarks]
  );

  const markBatches = useMemo(
    () => Array.from(new Set(flatMarks.map((r) => r.batch).filter(Boolean))).sort(),
    [flatMarks]
  );

  const filteredMarks = useMemo(
    () =>
      flatMarks
        .filter(
          (r) =>
            selectedTrainingType === "ALL" ||
            r.training_type === selectedTrainingType
        )
        .filter((r) => selectedMarkBatch === "ALL" || r.batch === selectedMarkBatch),
    [flatMarks, selectedTrainingType, selectedMarkBatch]
  );

  const downloadAttendanceExcel = () => {
    if (consolidated.length === 0) return;
    const rows = consolidated.map((item) => {
      const row: Record<string, string | number> = {
        Batch: item.batch,
        Program: item.program_name,
        Year: item.year,
        "Total Students": item.totalStudents,
        "Total Present": item.totalPresent,
        "Total Absent": item.totalAbsent,
        "Late Remarks (incl. in Present)": item.totalLate,
        "Attendance (%)": `${item.averageAttendance}%`,
      };
      sessionDates.forEach((session) => {
        const s = item.sessions[session] || { Present: 0, Absent: 0, Late: 0 };
        row[session] =
          s.Late > 0
            ? `P: ${s.Present} (Late: ${s.Late}), A: ${s.Absent}`
            : `P: ${s.Present}, A: ${s.Absent}`;
      });
      return row;
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Attendance_Summary");
    XLSX.writeFile(
      wb,
      `${selectedProgram || "training"}_attendance_summary.xlsx`.replace(/\s+/g, "_")
    );
  };

  const downloadMarksExcel = () => {
    if (filteredMarks.length === 0) return;
    const rows = filteredMarks.map((r) => {
      const out: Record<string, string | number> = {
        UID: r.uid,
        Name: r.name,
        Department: r.department,
        Batch: r.batch,
        "Training Type": r.training_type,
        Semester: r.semester,
        "Total Marks": Number(r.total_marks.toFixed(1)),
        "Average Marks": Number(r.average_marks.toFixed(1)),
      };
      r.categories.forEach((c) => {
        out[c.category_name] = c.marks;
      });
      return out;
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Training_Marks");
    XLSX.writeFile(wb, "training_marks_summary.xlsx");
  };

  return (
    <div className="space-y-5">
      <div className="border-b border-zinc-200 pb-3">
        <h1 className="text-xl font-semibold text-zinc-900">
          Attendance &amp; Marks
        </h1>
        <p className="text-sm text-zinc-500 mt-0.5">
          Consolidated batch attendance and uploaded training assessment marks.
        </p>
      </div>

      <Tabs defaultValue="attendance" className="space-y-4">
        <TabsList className="grid w-full max-w-sm grid-cols-2 bg-zinc-100 border border-zinc-200">
          <TabsTrigger
            value="attendance"
            className="data-[state=active]:bg-white data-[state=active]:text-zinc-900"
          >
            Attendance
          </TabsTrigger>
          <TabsTrigger
            value="marks"
            className="data-[state=active]:bg-white data-[state=active]:text-zinc-900"
          >
            Marks ({filteredMarks.length})
          </TabsTrigger>
        </TabsList>

        {/* ATTENDANCE TAB */}
        <TabsContent value="attendance" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg border border-zinc-200 bg-white p-4">
            <div className="flex flex-wrap gap-3">
              <div className="space-y-1 min-w-[200px]">
                <label className="text-xs font-medium text-zinc-600">
                  Training Program
                </label>
                <Select value={selectedProgram} onValueChange={setSelectedProgram}>
                  <SelectTrigger className="h-9 border-zinc-200 text-sm">
                    <SelectValue placeholder="All Programs" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Programs</SelectItem>
                    {programs.map((p) => (
                      <SelectItem key={p} value={p}>
                        {p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1 min-w-[160px]">
                <label className="text-xs font-medium text-zinc-600">
                  Batch
                </label>
                <Select value={selectedBatch} onValueChange={setSelectedBatch}>
                  <SelectTrigger className="h-9 border-zinc-200 text-sm">
                    <SelectValue placeholder="All Batches" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Batches</SelectItem>
                    {batches.map((b) => (
                      <SelectItem key={b} value={b}>
                        {b}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <Button
              type="button"
              onClick={downloadAttendanceExcel}
              disabled={consolidated.length === 0}
              className="h-9 bg-[#153f74] hover:bg-[#10325d] text-white text-xs font-medium"
            >
              Export Excel
            </Button>
          </div>

          <p className="text-xs text-zinc-500">
            Note: <strong>Late</strong> is counted as <strong>Present</strong> with a Late remark (it is never counted as Absent).
          </p>

          {attError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {attError}
            </div>
          )}

          <div className="rounded-lg border border-zinc-200 bg-white overflow-x-auto">
            {loadingAtt ? (
              <div className="py-12 text-center text-sm text-zinc-500">
                Loading attendance records...
              </div>
            ) : consolidated.length === 0 ? (
              <div className="py-12 text-center text-sm text-zinc-500">
                No attendance records match the selected filters.
              </div>
            ) : (
              <Table>
                <TableHeader className="bg-zinc-50">
                  <TableRow className="border-b border-zinc-200">
                    <TableHead className="font-semibold text-zinc-700">Batch</TableHead>
                    <TableHead className="font-semibold text-zinc-700">Program</TableHead>
                    <TableHead className="font-semibold text-zinc-700">Year</TableHead>
                    {sessionDates.map((session) => (
                      <TableHead
                        key={session}
                        className="font-semibold text-zinc-700 text-center min-w-[120px]"
                      >
                        {session}
                      </TableHead>
                    ))}
                    <TableHead className="font-semibold text-zinc-700 text-right">
                      Students
                    </TableHead>
                    <TableHead className="font-semibold text-zinc-700 text-right">
                      Present
                    </TableHead>
                    <TableHead className="font-semibold text-zinc-700 text-right">
                      Absent
                    </TableHead>
                    <TableHead className="font-semibold text-zinc-700 text-right">
                      Late
                    </TableHead>
                    <TableHead className="font-semibold text-zinc-700 text-right">
                      Avg %
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {consolidated.map((item, idx) => (
                    <TableRow
                      key={idx}
                      className="border-b border-zinc-100 last:border-b-0"
                    >
                      <TableCell className="font-semibold text-zinc-900 whitespace-nowrap">
                        {item.batch}
                      </TableCell>
                      <TableCell className="text-zinc-700">
                        {item.program_name}
                      </TableCell>
                      <TableCell className="text-zinc-700 uppercase">
                        {item.year}
                      </TableCell>
                      {sessionDates.map((session) => {
                        const s = item.sessions[session] || {
                          Present: 0,
                          Absent: 0,
                          Late: 0,
                        };
                        return (
                          <TableCell
                            key={session}
                            className="text-center text-xs whitespace-nowrap"
                          >
                            <div className="space-y-0.5">
                              <div className="text-emerald-700 font-medium">
                                P: {s.Present}
                                {s.Late > 0 && (
                                  <span className="text-zinc-500 font-normal">
                                    {" "}
                                    (L: {s.Late})
                                  </span>
                                )}
                              </div>
                              <div className="text-red-700">A: {s.Absent}</div>
                            </div>
                          </TableCell>
                        );
                      })}
                      <TableCell className="text-right font-medium text-zinc-900">
                        {item.totalStudents}
                      </TableCell>
                      <TableCell className="text-right font-medium text-emerald-700">
                        {item.totalPresent}
                      </TableCell>
                      <TableCell className="text-right font-medium text-red-700">
                        {item.totalAbsent}
                      </TableCell>
                      <TableCell className="text-right text-zinc-600">
                        {item.totalLate}
                      </TableCell>
                      <TableCell className="text-right">
                        <Badge
                          variant="outline"
                          className={
                            item.averageAttendance >= 75
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200 font-semibold"
                              : "bg-red-50 text-red-700 border-red-200 font-semibold"
                          }
                        >
                          {item.averageAttendance}%
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </TabsContent>

        {/* MARKS TAB */}
        <TabsContent value="marks" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg border border-zinc-200 bg-white p-4">
            <div className="flex flex-wrap gap-3">
              <div className="space-y-1 min-w-[200px]">
                <label className="text-xs font-medium text-zinc-600">
                  Training Type
                </label>
                <Select
                  value={selectedTrainingType}
                  onValueChange={setSelectedTrainingType}
                >
                  <SelectTrigger className="h-9 border-zinc-200 text-sm">
                    <SelectValue placeholder="All Types" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Types</SelectItem>
                    {trainingTypes.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1 min-w-[160px]">
                <label className="text-xs font-medium text-zinc-600">
                  Batch
                </label>
                <Select
                  value={selectedMarkBatch}
                  onValueChange={setSelectedMarkBatch}
                >
                  <SelectTrigger className="h-9 border-zinc-200 text-sm">
                    <SelectValue placeholder="All Batches" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Batches</SelectItem>
                    {markBatches.map((b) => (
                      <SelectItem key={b} value={b}>
                        {b}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <Button
              type="button"
              onClick={downloadMarksExcel}
              disabled={filteredMarks.length === 0}
              className="h-9 bg-[#153f74] hover:bg-[#10325d] text-white text-xs font-medium"
            >
              Export Marks (.xlsx)
            </Button>
          </div>

          {marksError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {marksError}
            </div>
          )}

          <div className="rounded-lg border border-zinc-200 bg-white overflow-x-auto">
            {loadingMarks ? (
              <div className="py-12 text-center text-sm text-zinc-500">
                Loading training marks...
              </div>
            ) : filteredMarks.length === 0 ? (
              <div className="py-12 text-center text-sm text-zinc-500">
                No training marks uploaded yet. Upload marks in the Training Performance section.
              </div>
            ) : (
              <Table>
                <TableHeader className="bg-zinc-50">
                  <TableRow className="border-b border-zinc-200">
                    <TableHead className="font-semibold text-zinc-700">UID</TableHead>
                    <TableHead className="font-semibold text-zinc-700">Name</TableHead>
                    <TableHead className="font-semibold text-zinc-700">Dept</TableHead>
                    <TableHead className="font-semibold text-zinc-700">Batch</TableHead>
                    <TableHead className="font-semibold text-zinc-700">Type</TableHead>
                    <TableHead className="font-semibold text-zinc-700">Semester</TableHead>
                    <TableHead className="font-semibold text-zinc-700">Categories</TableHead>
                    <TableHead className="font-semibold text-zinc-700 text-right">
                      Avg
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredMarks.map((r, idx) => (
                    <TableRow
                      key={idx}
                      className="border-b border-zinc-100 last:border-b-0"
                    >
                      <TableCell className="font-mono text-xs text-zinc-700 whitespace-nowrap">
                        {r.uid}
                      </TableCell>
                      <TableCell className="font-medium text-zinc-900">
                        {r.name}
                      </TableCell>
                      <TableCell className="text-zinc-700">{r.department}</TableCell>
                      <TableCell className="text-zinc-700">{r.batch}</TableCell>
                      <TableCell className="text-zinc-800">{r.training_type}</TableCell>
                      <TableCell className="text-zinc-600 whitespace-nowrap">
                        {r.semester}
                      </TableCell>
                      <TableCell className="text-xs text-zinc-700">
                        {r.categories.map((c) => `${c.category_name}: ${c.marks}`).join(" · ")}
                      </TableCell>
                      <TableCell className="text-right font-semibold text-zinc-900">
                        {r.average_marks.toFixed(1)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default Attendance;
