import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export interface AnalyticsFilters {
  batch: string;
  department: string;
  semester: string;
  groupBy: "batch" | "department" | "semester";
  search: string;
}

interface FilterOptions {
  batches: string[];
  departments: string[];
  semesters: string[];
}

interface GlobalFiltersProps {
  filters: AnalyticsFilters;
  setFilters: React.Dispatch<React.SetStateAction<AnalyticsFilters>>;
  onReset: () => void;
}

export default function GlobalFilters({
  filters,
  setFilters,
  onReset,
}: GlobalFiltersProps) {
  const [options, setOptions] = useState<FilterOptions>({
    batches: [],
    departments: [],
    semesters: [
      "Semester 1",
      "Semester 2",
      "Semester 3",
      "Semester 4",
      "Semester 5",
      "Semester 6",
      "Semester 7",
      "Semester 8",
    ],
  });

  useEffect(() => {
    let cancelled = false;
    apiFetch("/api/program_coordinator/analytics-filters/", {
      credentials: "include",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        setOptions({
          batches: Array.isArray(data.batches) ? data.batches : [],
          departments: Array.isArray(data.departments) ? data.departments : [],
          semesters:
            Array.isArray(data.semesters) && data.semesters.length > 0
              ? data.semesters
              : options.semesters,
        });
      })
      .catch(() => {
        // Keep safe defaults
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const update = <K extends keyof AnalyticsFilters>(
    key: K,
    value: AnalyticsFilters[K]
  ) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  const hasActiveFilter = Boolean(
    filters.batch || filters.department || filters.semester || filters.search
  );

  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4 space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="space-y-1">
          <Label htmlFor="pc-search" className="text-xs font-medium text-zinc-600">
            Search Student
          </Label>
          <Input
            id="pc-search"
            placeholder="Name or UID..."
            value={filters.search}
            onChange={(e) => update("search", e.target.value)}
            className="h-9 border-zinc-200 text-sm"
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor="pc-batch" className="text-xs font-medium text-zinc-600">
            Batch
          </Label>
          <Select
            value={filters.batch || "all"}
            onValueChange={(val) => update("batch", val === "all" ? "" : val)}
          >
            <SelectTrigger id="pc-batch" className="h-9 border-zinc-200 text-sm">
              <SelectValue placeholder="All Batches" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Batches</SelectItem>
              {options.batches.map((b) => (
                <SelectItem key={b} value={b}>
                  {b}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label htmlFor="pc-department" className="text-xs font-medium text-zinc-600">
            Department
          </Label>
          <Select
            value={filters.department || "all"}
            onValueChange={(val) =>
              update("department", val === "all" ? "" : val)
            }
          >
            <SelectTrigger id="pc-department" className="h-9 border-zinc-200 text-sm">
              <SelectValue placeholder="All Departments" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Departments</SelectItem>
              {options.departments.map((d) => (
                <SelectItem key={d} value={d}>
                  {d}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label htmlFor="pc-semester" className="text-xs font-medium text-zinc-600">
            Semester
          </Label>
          <Select
            value={filters.semester || "all"}
            onValueChange={(val) =>
              update("semester", val === "all" ? "" : val)
            }
          >
            <SelectTrigger id="pc-semester" className="h-9 border-zinc-200 text-sm">
              <SelectValue placeholder="All Semesters" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Semesters</SelectItem>
              {options.semesters.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-100">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-zinc-500">Group Summary By:</span>
          <div className="inline-flex rounded-md border border-zinc-200 overflow-hidden">
            {(["batch", "department", "semester"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => update("groupBy", option)}
                className={`px-3 py-1.5 text-xs font-medium transition-colors border-r border-zinc-200 last:border-r-0 ${
                  filters.groupBy === option
                    ? "bg-[#153f74] text-white"
                    : "bg-white text-zinc-700 hover:bg-zinc-50"
                }`}
              >
                {option.charAt(0).toUpperCase() + option.slice(1)}
              </button>
            ))}
          </div>
        </div>

        {hasActiveFilter && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onReset}
            className="h-8 text-xs border-zinc-200 text-zinc-700"
          >
            Reset Filters
          </Button>
        )}
      </div>
    </div>
  );
}
