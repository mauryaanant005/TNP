import React, { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { ChevronDown, ChevronRight } from "lucide-react";

interface AttendanceSummary {
  attendance_percentage: number;
  total_sessions: number;
  present_count: number;
  absent_count: number;
  late_count: number;
}

interface PerformanceCategory {
  category_name: string;
  marks: number | string;
}

interface PerformanceItem {
  training_type: string;
  semester: string;
  total_marks: number | string;
  average_marks: number | string;
  categories: PerformanceCategory[];
}

interface StudentRow {
  uid: string;
  name: string;
  batch: string;
  department: string;
  attendance_summary: AttendanceSummary;
  performance_summary: PerformanceItem[];
}

interface Props {
  batch: string;
  department: string;
  semester: string;
  search: string;
}

export default function StudentAnalytics({
  batch,
  department,
  semester,
  search,
}: Props) {
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [expandedUid, setExpandedUid] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset to page 1 when filters change
  useEffect(() => {
    setPage(1);
  }, [batch, department, semester, search, pageSize]);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          page: String(page),
          page_size: String(pageSize),
        });
        if (batch) params.append("batch", batch);
        if (department) params.append("department", department);
        if (semester) params.append("semester", semester);
        if (search.trim()) params.append("search", search.trim());

        const response = await apiFetch(
          `/api/program_coordinator/student-analytics/?${params}`,
          { credentials: "include" }
        );
        if (!response.ok) {
          throw new Error(`Failed to fetch students (${response.status})`);
        }
        const result = await response.json();
        if (cancelled) return;
        if (Array.isArray(result)) {
          setStudents(result);
          setTotalCount(result.length);
        } else {
          setStudents(Array.isArray(result.results) ? result.results : []);
          setTotalCount(Number(result.count || 0));
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Failed to load students."
          );
          setStudents([]);
          setTotalCount(0);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [batch, department, semester, search, page, pageSize]);

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const startIdx = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endIdx = Math.min(totalCount, page * pageSize);

  const avgScoreForStudent = (row: StudentRow) => {
    const items = row.performance_summary || [];
    if (items.length === 0) return null;
    const sum = items.reduce((acc, p) => acc + Number(p.average_marks || 0), 0);
    return (sum / items.length).toFixed(1);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-zinc-900">Students</h2>
          <p className="text-xs text-zinc-500">
            Click a row to inspect attendance and assessment breakdown.
          </p>
        </div>
        <span className="text-xs font-medium text-zinc-600">
          {totalCount} {totalCount === 1 ? "student" : "students"}
        </span>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="rounded-lg border border-zinc-200 bg-white overflow-x-auto">
        {loading ? (
          <div className="py-12 text-center text-sm text-zinc-500">
            Loading students...
          </div>
        ) : students.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-sm font-medium text-zinc-800">
              No students match the selected filters
            </p>
            <p className="text-xs text-zinc-500 mt-1">
              Adjust your search, batch, department, or semester filters.
            </p>
          </div>
        ) : (
          <Table>
            <TableHeader className="bg-zinc-50">
              <TableRow className="border-b border-zinc-200">
                <TableHead className="w-8" />
                <TableHead className="font-semibold text-zinc-700">UID</TableHead>
                <TableHead className="font-semibold text-zinc-700">Name</TableHead>
                <TableHead className="font-semibold text-zinc-700">Dept</TableHead>
                <TableHead className="font-semibold text-zinc-700">Batch</TableHead>
                <TableHead className="font-semibold text-zinc-700 text-right">
                  Attendance
                </TableHead>
                <TableHead className="font-semibold text-zinc-700 text-right">
                  Avg Score
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {students.map((student) => {
                const isExpanded = expandedUid === student.uid;
                const avgScore = avgScoreForStudent(student);
                const att = student.attendance_summary;
                return (
                  <React.Fragment key={student.uid}>
                    <TableRow
                      onClick={() =>
                        setExpandedUid(isExpanded ? null : student.uid)
                      }
                      className={`cursor-pointer border-b border-zinc-100 hover:bg-zinc-50/70 ${
                        isExpanded ? "bg-slate-50" : ""
                      }`}
                    >
                      <TableCell className="pr-0 text-zinc-400">
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4" />
                        ) : (
                          <ChevronRight className="h-4 w-4" />
                        )}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-zinc-700 whitespace-nowrap">
                        {student.uid}
                      </TableCell>
                      <TableCell className="font-medium text-zinc-900">
                        {student.name === student.uid ? "—" : student.name}
                      </TableCell>
                      <TableCell className="text-zinc-700 whitespace-nowrap">
                        {student.department}
                      </TableCell>
                      <TableCell className="text-zinc-700 whitespace-nowrap">
                        {student.batch}
                      </TableCell>
                      <TableCell className="text-right text-zinc-800 whitespace-nowrap">
                        {att.total_sessions > 0
                          ? `${att.attendance_percentage}%`
                          : "—"}
                      </TableCell>
                      <TableCell className="text-right font-medium text-zinc-900 whitespace-nowrap">
                        {avgScore !== null ? avgScore : "—"}
                      </TableCell>
                    </TableRow>

                    {isExpanded && (
                      <TableRow className="bg-zinc-50/60 border-b border-zinc-200">
                        <TableCell colSpan={7} className="p-4">
                          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                            <div className="rounded-md border border-zinc-200 bg-white p-3 space-y-2">
                              <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
                                Attendance Breakdown
                              </p>
                              <div className="grid grid-cols-2 gap-2 text-xs">
                                <div className="rounded border border-zinc-100 bg-zinc-50 px-2.5 py-1.5">
                                  <span className="text-zinc-500">Sessions</span>
                                  <p className="font-semibold text-zinc-900">
                                    {att.total_sessions}
                                  </p>
                                </div>
                                <div className="rounded border border-zinc-100 bg-zinc-50 px-2.5 py-1.5">
                                  <span className="text-zinc-500">Present</span>
                                  <p className="font-semibold text-emerald-700">
                                    {att.present_count}
                                  </p>
                                </div>
                                <div className="rounded border border-zinc-100 bg-zinc-50 px-2.5 py-1.5">
                                  <span className="text-zinc-500">Absent</span>
                                  <p className="font-semibold text-red-700">
                                    {att.absent_count}
                                  </p>
                                </div>
                                <div className="rounded border border-zinc-100 bg-zinc-50 px-2.5 py-1.5">
                                  <span className="text-zinc-500">Late</span>
                                  <p className="font-semibold text-amber-700">
                                    {att.late_count}
                                  </p>
                                </div>
                              </div>
                            </div>

                            <div className="lg:col-span-2 rounded-md border border-zinc-200 bg-white p-3 space-y-2">
                              <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
                                Training Performance
                              </p>
                              {!student.performance_summary ||
                              student.performance_summary.length === 0 ? (
                                <p className="text-xs text-zinc-500 py-3">
                                  No assessment records found for this student.
                                </p>
                              ) : (
                                <div className="space-y-2.5">
                                  {student.performance_summary.map((perf, i) => (
                                    <div
                                      key={i}
                                      className="rounded border border-zinc-200 p-2.5 text-xs"
                                    >
                                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                                        <span className="font-semibold text-zinc-900">
                                          {perf.training_type} · {perf.semester}
                                        </span>
                                        <span className="text-zinc-600">
                                          Total:{" "}
                                          <strong className="text-zinc-900">
                                            {Number(perf.total_marks || 0).toFixed(1)}
                                          </strong>{" "}
                                          · Avg:{" "}
                                          <strong className="text-zinc-900">
                                            {Number(perf.average_marks || 0).toFixed(1)}
                                          </strong>
                                        </span>
                                      </div>
                                      <div className="flex flex-wrap gap-1.5">
                                        {(perf.categories || []).map((c, j) => (
                                          <span
                                            key={j}
                                            className="px-2 py-0.5 rounded border border-zinc-200 bg-zinc-50 text-zinc-700"
                                          >
                                            {c.category_name}: {c.marks}
                                          </span>
                                        ))}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                  </React.Fragment>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>

      {/* Pagination Footer */}
      {totalCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-zinc-600">
          <span>
            Showing {startIdx}–{endIdx} of {totalCount} students
          </span>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span>Rows:</span>
              <Select
                value={String(pageSize)}
                onValueChange={(v) => setPageSize(Number(v))}
              >
                <SelectTrigger className="h-8 w-[72px] border-zinc-200 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="25">25</SelectItem>
                  <SelectItem value="50">50</SelectItem>
                  <SelectItem value="100">100</SelectItem>
                  <SelectItem value="200">200</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-8 px-2.5 text-xs border-zinc-200"
              >
                Previous
              </Button>
              <span className="px-1.5 font-medium text-zinc-800">
                Page {page} / {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page >= totalPages || loading}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="h-8 px-2.5 text-xs border-zinc-200"
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
