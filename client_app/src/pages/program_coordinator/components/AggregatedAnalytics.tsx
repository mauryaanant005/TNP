import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface AttendanceSummary {
  average_attendance?: number;
  late_percentage?: number;
  absent_percentage?: number;
  total_students_attended?: number;
  total_sessions?: number;
  late_sessions?: number;
  absent_sessions?: number;
}

interface PerformanceOverview {
  average_score?: number;
  min_score?: number;
  max_score?: number;
  std_dev_score?: number;
  total_students_tested?: number;
}

interface GroupRow {
  group_by?: string;
  label?: string;
  batch: string;
  department: string;
  semester: string;
  attendance_summary: AttendanceSummary;
  performance_overview: PerformanceOverview;
  performance_by_category: Record<string, number>;
}

interface Props {
  groupBy: string;
  batch?: string;
  department?: string;
  semester?: string;
}

export default function AggregateAnalytics({
  groupBy,
  batch,
  department,
  semester,
}: Props) {
  const [data, setData] = useState<GroupRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const rowKey = (item: GroupRow) =>
    item.label ||
    (groupBy === "department"
      ? item.department
      : groupBy === "semester"
      ? item.semester
      : item.batch);

  useEffect(() => {
    let cancelled = false;
    const fetchData = async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ group_by: groupBy });
        if (batch) params.append("batch", batch);
        if (department) params.append("department", department);
        if (semester) params.append("semester", semester);

        const response = await apiFetch(
          `/api/program_coordinator/aggregate-analytics/?${params}`,
          { credentials: "include" }
        );
        if (!response.ok) {
          throw new Error(`Failed to fetch summary (${response.status})`);
        }
        const result: GroupRow[] = await response.json();
        if (cancelled) return;
        const rows = Array.isArray(result) ? result : [];
        setData(rows);
        setSelectedKey((prev) =>
          prev && rows.some((r) => rowKey(r) === prev)
            ? prev
            : rows.length > 0
            ? rowKey(rows[0])
            : null
        );
      } catch (err: unknown) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Failed to load summary data."
          );
          setData([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchData();
    return () => {
      cancelled = true;
    };
  }, [batch, department, semester, groupBy]);

  const groupHeading =
    groupBy === "department"
      ? "Department"
      : groupBy === "semester"
      ? "Semester"
      : "Batch";

  if (loading) {
    return (
      <div className="rounded-lg border border-zinc-200 bg-white py-10 text-center text-sm text-zinc-500">
        Loading summary...
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        {error}
      </div>
    );
  }

  if (data.length === 0) {
    return (
      <div className="rounded-lg border border-zinc-200 bg-white py-10 text-center">
        <p className="text-sm font-medium text-zinc-800">
          No summary data for the selected filters
        </p>
        <p className="text-xs text-zinc-500 mt-1">
          Try clearing a filter or uploading attendance and performance records.
        </p>
      </div>
    );
  }

  const attendanceChart = data.map((item) => ({
    name: rowKey(item),
    Present: item.attendance_summary?.average_attendance ?? 0,
    Absent: item.attendance_summary?.absent_percentage ?? 0,
    Late: item.attendance_summary?.late_percentage ?? 0,
  }));

  const performanceChart = data.map((item) => ({
    name: rowKey(item),
    Avg: item.performance_overview?.average_score ?? 0,
    Max: item.performance_overview?.max_score ?? 0,
    Min: item.performance_overview?.min_score ?? 0,
  }));

  const hasAttendance = attendanceChart.some(
    (d) => d.Present > 0 || d.Absent > 0 || d.Late > 0
  );
  const hasPerformance = performanceChart.some(
    (d) => d.Avg > 0 || d.Max > 0 || d.Min > 0
  );

  const activeRow = data.find((r) => rowKey(r) === selectedKey) || data[0];
  const categoryData = Object.entries(activeRow?.performance_by_category || {}).map(
    ([category, score]) => ({ category, score })
  );

  return (
    <div className="space-y-4">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-semibold text-zinc-900">
          Summary by {groupHeading}
        </h2>
        <span className="text-xs text-zinc-500">
          {data.length} {data.length === 1 ? "group" : "groups"}
        </span>
      </div>

      {/* Breakdown Table */}
      <div className="rounded-lg border border-zinc-200 bg-white overflow-x-auto">
        <Table>
          <TableHeader className="bg-zinc-50">
            <TableRow className="border-b border-zinc-200">
              <TableHead className="font-semibold text-zinc-700">
                {groupHeading}
              </TableHead>
              <TableHead className="font-semibold text-zinc-700 text-right">
                Tested
              </TableHead>
              <TableHead className="font-semibold text-zinc-700 text-right">
                Avg Score
              </TableHead>
              <TableHead className="font-semibold text-zinc-700 text-right">
                Min / Max
              </TableHead>
              <TableHead className="font-semibold text-zinc-700 text-right">
                Attendance
              </TableHead>
              <TableHead className="font-semibold text-zinc-700 text-right">
                Sessions
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.map((item) => {
              const key = rowKey(item);
              const selected = key === rowKey(activeRow);
              return (
                <TableRow
                  key={key}
                  onClick={() => setSelectedKey(key)}
                  className={`cursor-pointer border-b border-zinc-100 last:border-b-0 transition-colors ${
                    selected ? "bg-slate-50" : "hover:bg-zinc-50/70"
                  }`}
                >
                  <TableCell className="font-medium text-zinc-900">
                    {key}
                  </TableCell>
                  <TableCell className="text-right text-zinc-700">
                    {item.performance_overview?.total_students_tested ?? 0}
                  </TableCell>
                  <TableCell className="text-right font-medium text-zinc-900">
                    {item.performance_overview?.average_score !== undefined
                      ? item.performance_overview.average_score
                      : "—"}
                  </TableCell>
                  <TableCell className="text-right text-zinc-600">
                    {item.performance_overview?.min_score !== undefined
                      ? `${item.performance_overview.min_score} / ${item.performance_overview.max_score}`
                      : "—"}
                  </TableCell>
                  <TableCell className="text-right text-zinc-900">
                    {item.attendance_summary?.total_sessions
                      ? `${item.attendance_summary.average_attendance}%`
                      : "—"}
                  </TableCell>
                  <TableCell className="text-right text-zinc-600">
                    {item.attendance_summary?.total_sessions ?? 0}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-lg border border-zinc-200 bg-white p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-600 mb-3">
            Attendance by {groupHeading} (%)
          </h3>
          {hasAttendance ? (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={attendanceChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Present" fill="#153f74" radius={[3, 3, 0, 0]} />
                <Bar dataKey="Absent" fill="#dc2626" radius={[3, 3, 0, 0]} />
                <Bar dataKey="Late" fill="#d97706" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[240px] flex items-center justify-center text-xs text-zinc-500">
              No attendance records for the selected filters.
            </div>
          )}
        </div>

        <div className="rounded-lg border border-zinc-200 bg-white p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-600 mb-3">
            Performance Scores by {groupHeading}
          </h3>
          {hasPerformance ? (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={performanceChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Avg" fill="#153f74" radius={[3, 3, 0, 0]} />
                <Bar dataKey="Max" fill="#059669" radius={[3, 3, 0, 0]} />
                <Bar dataKey="Min" fill="#dc2626" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[240px] flex items-center justify-center text-xs text-zinc-500">
              No performance records for the selected filters.
            </div>
          )}
        </div>
      </div>

      {/* Category breakdown for selected row */}
      {categoryData.length > 0 && (
        <div className="rounded-lg border border-zinc-200 bg-white p-4">
          <div className="flex items-baseline justify-between mb-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-600">
              Category Breakdown — {rowKey(activeRow)}
            </h3>
            <span className="text-xs text-zinc-500">Average marks (0–100)</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
            {categoryData.map((c) => (
              <div
                key={c.category}
                className="rounded-md border border-zinc-200 bg-zinc-50/70 px-3 py-2"
              >
                <p className="text-xs text-zinc-500 truncate">{c.category}</p>
                <p className="text-base font-semibold text-zinc-900 mt-0.5">
                  {c.score}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
