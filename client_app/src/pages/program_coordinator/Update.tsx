import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "@/lib/api";
import { getCookie } from "@/utils";
import { Input } from "@/components/ui/input";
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
import toast from "react-hot-toast";

interface AttendanceRecord {
  uid: string | number;
  name: string;
  batch: string;
  session: string;
  present: string;
  late?: string;
}

const Update = () => {
  const [attendanceData, setAttendanceData] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedSession, setSelectedSession] = useState<string>("all");
  const [selectedBranch, setSelectedBranch] = useState<string>("all");
  const [currentPage, setCurrentPage] = useState(1);
  const [updatingKey, setUpdatingKey] = useState<string | null>(null);
  const rowsPerPage = 25;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    apiFetch("/api/program_coordinator/attendance/attendance_data/", {
      credentials: "include",
    })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP error ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (!cancelled) setAttendanceData(Array.isArray(data) ? data : []);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Failed to load attendance records."
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const uniqueSessions = useMemo(
    () =>
      Array.from(
        new Set(attendanceData.map((r) => r.session).filter(Boolean))
      ).sort(),
    [attendanceData]
  );

  const uniqueBranches = useMemo(
    () =>
      Array.from(
        new Set(attendanceData.map((r) => r.batch).filter(Boolean))
      ).sort(),
    [attendanceData]
  );

  const filteredData = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return attendanceData
      .filter((r) => selectedSession === "all" || r.session === selectedSession)
      .filter((r) => selectedBranch === "all" || r.batch === selectedBranch)
      .filter((r) => {
        if (!q) return true;
        return (
          String(r.uid).toLowerCase().includes(q) ||
          String(r.name || "").toLowerCase().includes(q) ||
          String(r.batch || "").toLowerCase().includes(q) ||
          String(r.present || "").toLowerCase().includes(q)
        );
      });
  }, [attendanceData, selectedSession, selectedBranch, searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedSession, selectedBranch]);

  const totalPages = Math.max(1, Math.ceil(filteredData.length / rowsPerPage));
  const startIndex = (currentPage - 1) * rowsPerPage;
  const paginatedData = filteredData.slice(startIndex, startIndex + rowsPerPage);

  const handleUpdate = async (
    uid: string | number,
    session: string,
    currentStatus: string
  ) => {
    const newStatus = currentStatus === "Present" ? "Absent" : "Present";
    const key = `${uid}__${session}`;
    setUpdatingKey(key);
    try {
      const res = await apiFetch(
        "/api/program_coordinator/update-attendance/attendance_data/",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRFToken": getCookie("csrftoken") || "",
          },
          body: JSON.stringify({ uid, session, new_status: newStatus }),
          credentials: "include",
        }
      );
      if (!res.ok) throw new Error(`HTTP error ${res.status}`);
      setAttendanceData((prev) =>
        prev.map((r) =>
          r.uid === uid && r.session === session
            ? { ...r, present: newStatus }
            : r
        )
      );
      toast.success(`Marked ${uid} as ${newStatus}.`);
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Failed to update attendance."
      );
    } finally {
      setUpdatingKey(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="border-b border-zinc-200 pb-3">
        <h1 className="text-xl font-semibold text-zinc-900">
          Attendance Grievance
        </h1>
        <p className="text-sm text-zinc-500 mt-0.5">
          Search session attendance records and correct a student&apos;s Present / Absent status.
        </p>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 rounded-lg border border-zinc-200 bg-white p-4">
        <div className="space-y-1">
          <label className="text-xs font-medium text-zinc-600">Search</label>
          <Input
            placeholder="UID, name, branch, or status..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-9 border-zinc-200 text-sm"
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-zinc-600">Session</label>
          <Select value={selectedSession} onValueChange={setSelectedSession}>
            <SelectTrigger className="h-9 border-zinc-200 text-sm">
              <SelectValue placeholder="All Sessions" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Sessions</SelectItem>
              {uniqueSessions.map((session) => (
                <SelectItem key={session} value={session}>
                  {session}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-zinc-600">Branch / Batch</label>
          <Select value={selectedBranch} onValueChange={setSelectedBranch}>
            <SelectTrigger className="h-9 border-zinc-200 text-sm">
              <SelectValue placeholder="All Branches" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Branches</SelectItem>
              {uniqueBranches.map((branch) => (
                <SelectItem key={branch} value={branch}>
                  {branch}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="rounded-lg border border-zinc-200 bg-white overflow-x-auto">
        {loading ? (
          <div className="py-12 text-center text-sm text-zinc-500">
            Loading attendance records...
          </div>
        ) : paginatedData.length === 0 ? (
          <div className="py-12 text-center text-sm text-zinc-500">
            No records match the selected filters.
          </div>
        ) : (
          <Table>
            <TableHeader className="bg-zinc-50">
              <TableRow className="border-b border-zinc-200">
                <TableHead className="font-semibold text-zinc-700">UID</TableHead>
                <TableHead className="font-semibold text-zinc-700">Name</TableHead>
                <TableHead className="font-semibold text-zinc-700">Batch</TableHead>
                <TableHead className="font-semibold text-zinc-700">Session</TableHead>
                <TableHead className="font-semibold text-zinc-700">Status</TableHead>
                <TableHead className="font-semibold text-zinc-700 text-right">
                  Action
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedData.map((record, idx) => {
                const isPresent = record.present === "Present";
                const rowKey = `${record.uid}__${record.session}`;
                return (
                  <TableRow
                    key={`${rowKey}_${idx}`}
                    className="border-b border-zinc-100 last:border-b-0"
                  >
                    <TableCell className="font-mono text-xs text-zinc-700 whitespace-nowrap">
                      {record.uid}
                    </TableCell>
                    <TableCell className="font-medium text-zinc-900">
                      {record.name}
                    </TableCell>
                    <TableCell className="text-zinc-700">{record.batch}</TableCell>
                    <TableCell className="text-zinc-600 whitespace-nowrap">
                      {record.session}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={
                          isPresent
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-red-50 text-red-700 border-red-200"
                        }
                      >
                        {isPresent && record.late === "Late"
                          ? "Present (Late)"
                          : record.present}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={updatingKey === rowKey}
                        onClick={() =>
                          handleUpdate(record.uid, record.session, record.present)
                        }
                        className="h-8 text-xs border-zinc-200 text-zinc-800 hover:bg-zinc-50"
                      >
                        {updatingKey === rowKey
                          ? "Updating..."
                          : isPresent
                          ? "Mark Absent"
                          : "Mark Present"}
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>

      {/* Pagination */}
      {filteredData.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-600">
          <span>
            Showing {startIndex + 1}–
            {Math.min(startIndex + rowsPerPage, filteredData.length)} of{" "}
            {filteredData.length} records
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="h-8 px-2.5 text-xs border-zinc-200"
            >
              Previous
            </Button>
            <span className="px-1.5 font-medium text-zinc-800">
              Page {currentPage} / {totalPages}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={currentPage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="h-8 px-2.5 text-xs border-zinc-200"
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default Update;
