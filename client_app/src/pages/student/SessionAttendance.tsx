import React, { useEffect, useMemo, useState } from "react";
import { apiFetch } from "@/lib/api";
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
import { Badge } from "@/components/ui/badge";

interface AttendanceRow {
  date: string;
  session: string;
  status: "Present" | "Absent";
  remark: string;
  program_name: string;
}

const SessionAttendance: React.FC = () => {
  const [attendanceData, setAttendanceData] = useState<AttendanceRow[]>([]);
  const [selectedProgram, setSelectedProgram] = useState("All");
  const [selectedSession, setSelectedSession] = useState("All");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const fetchData = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await apiFetch(`/api/student/attendance-data/`, {
          method: "GET",
          credentials: "include",
          headers: { Accept: "application/json" },
        });

        if (!res.ok) {
          const errorData = await res.json().catch(() => ({}));
          throw new Error(errorData.error || "Failed to load attendance records.");
        }

        const data = await res.json();
        const rows: AttendanceRow[] = Array.isArray(data)
          ? data.map((entry: { session?: string; present?: string; late?: string; program_name?: string }) => {
              const rawSession = String(entry.session || "");
              const parts = rawSession.split(" - ");
              const date = parts.length > 1 ? parts[0] : "—";
              const session = parts.length > 1 ? parts.slice(1).join(" - ") : rawSession || "Session";
              return {
                date,
                session,
                status: entry.present === "Present" ? "Present" : "Absent",
                remark: entry.late === "Late" ? "Late" : "On time",
                program_name: entry.program_name || "General",
              };
            })
          : [];

        if (!cancelled) setAttendanceData(rows);
      } catch (err: unknown) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load attendance records."
          );
          setAttendanceData([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchData();
    return () => {
      cancelled = true;
    };
  }, []);

  const programs = useMemo(
    () => Array.from(new Set(attendanceData.map((e) => e.program_name))).sort(),
    [attendanceData]
  );
  const sessions = useMemo(
    () => Array.from(new Set(attendanceData.map((e) => e.session))).sort(),
    [attendanceData]
  );

  const filteredData = useMemo(
    () =>
      attendanceData
        .filter((e) => selectedProgram === "All" || e.program_name === selectedProgram)
        .filter((e) => selectedSession === "All" || e.session === selectedSession),
    [attendanceData, selectedProgram, selectedSession]
  );

  const stats = useMemo(() => {
    const total = filteredData.length;
    const present = filteredData.filter((e) => e.status === "Present").length;
    const absent = total - present;
    const late = filteredData.filter((e) => e.remark === "Late").length;
    const pct = total > 0 ? ((present / total) * 100).toFixed(1) : "0.0";
    return { total, present, absent, late, pct };
  }, [filteredData]);

  return (
    <div className="space-y-5">
      <div className="border-b border-zinc-200 pb-4">
        <h1 className="text-xl font-semibold text-zinc-900">Training Attendance</h1>
        <p className="text-sm text-zinc-500 mt-0.5">
          Session-wise attendance records across your assigned training programs.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Summary metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-lg border border-zinc-200 bg-white px-4 py-3">
          <p className="text-xs font-medium text-zinc-500">Total Sessions</p>
          <p className="text-xl font-semibold text-zinc-900 mt-1">{stats.total}</p>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-white px-4 py-3">
          <p className="text-xs font-medium text-zinc-500">Present</p>
          <p className="text-xl font-semibold text-emerald-700 mt-1">{stats.present}</p>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-white px-4 py-3">
          <p className="text-xs font-medium text-zinc-500">Absent</p>
          <p className="text-xl font-semibold text-red-700 mt-1">{stats.absent}</p>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-white px-4 py-3">
          <p className="text-xs font-medium text-zinc-500">Attendance Rate</p>
          <p className="text-xl font-semibold text-[#153f74] mt-1">{stats.pct}%</p>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
        <div className="space-y-1">
          <label className="text-xs font-medium text-zinc-600">Program</label>
          <Select value={selectedProgram} onValueChange={setSelectedProgram}>
            <SelectTrigger className="border-zinc-200 text-zinc-900">
              <SelectValue placeholder="All Programs" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All">All Programs</SelectItem>
              {programs.map((program) => (
                <SelectItem key={program} value={program}>
                  {program}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-zinc-600">Session</label>
          <Select value={selectedSession} onValueChange={setSelectedSession}>
            <SelectTrigger className="border-zinc-200 text-zinc-900">
              <SelectValue placeholder="All Sessions" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All">All Sessions</SelectItem>
              {sessions.map((session) => (
                <SelectItem key={session} value={session}>
                  {session}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Table */}
      <div className="rounded-lg border border-zinc-200 overflow-hidden bg-white">
        {loading ? (
          <div className="py-12 text-center text-sm text-zinc-500">
            Loading attendance records...
          </div>
        ) : filteredData.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-sm font-medium text-zinc-800">No attendance records found</p>
            <p className="text-xs text-zinc-500 mt-1">
              Records will appear here once session attendance is logged by your coordinator.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-zinc-50">
                <TableRow className="border-b border-zinc-200">
                  <TableHead className="font-semibold text-zinc-700">Date</TableHead>
                  <TableHead className="font-semibold text-zinc-700">Session</TableHead>
                  <TableHead className="font-semibold text-zinc-700">Program</TableHead>
                  <TableHead className="font-semibold text-zinc-700">Status</TableHead>
                  <TableHead className="font-semibold text-zinc-700">Remark</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredData.map((entry, idx) => (
                  <TableRow key={idx} className="border-b border-zinc-100 last:border-b-0">
                    <TableCell className="text-zinc-700 whitespace-nowrap">{entry.date}</TableCell>
                    <TableCell className="text-zinc-900 font-medium">{entry.session}</TableCell>
                    <TableCell className="text-zinc-700">{entry.program_name}</TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={
                          entry.status === "Present"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-red-50 text-red-700 border-red-200"
                        }
                      >
                        {entry.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-zinc-600">{entry.remark}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  );
};

export default SessionAttendance;
