/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
const SEMESTER_OPTIONS = [
  "Semester 1",
  "Semester 2",
  "Semester 3",
  "Semester 4",
  "Semester 5",
  "Semester 6",
  "Semester 7",
  "Semester 8",
];

export default function GlobalFilters({ filters, setFilters }: { filters: any; setFilters: (arg:any)=>void }) {
  const handleFilterChange = (name:string, value:string) => {
    setFilters((prev:any) => ({ ...prev, [name]: value }));
  };

  return (
    <Card className="border border-zinc-200 shadow-none">
      <CardHeader className="pb-3">
        <CardTitle className="text-base font-semibold text-zinc-900">Filters</CardTitle>
        <CardDescription className="text-xs text-zinc-500">
          Narrow down and group student analytics data
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Student Filters */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-medium uppercase tracking-wide text-zinc-500">
              Student Filters
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="batch" className="text-xs text-zinc-700">Batch</Label>
                <Select
                  value={filters.batch || "all"}
                  onValueChange={(value) => {
                    handleFilterChange("batch", value === "all" ? "" : value);
                  }}
                >
                  <SelectTrigger id="batch" className="border-zinc-200">
                    <SelectValue placeholder="All Batches" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Batches</SelectItem>
                    <SelectItem value="2029">2029</SelectItem>
                    <SelectItem value="2028">2028</SelectItem>
                    <SelectItem value="2027">2027</SelectItem>
                    <SelectItem value="2026">2026</SelectItem>
                    <SelectItem value="2025">2025</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="department" className="text-xs text-zinc-700">Department</Label>
                <Input
                  id="department"
                  placeholder="e.g., IT, CMPN"
                  className="border-zinc-200"
                  value={filters.department}
                  onChange={(e) =>
                    handleFilterChange("department", e.target.value)
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="semester" className="text-xs text-zinc-700">Semester</Label>
                <Select
                  value={filters.semester || "all"}
                  onValueChange={(value) => {
                    handleFilterChange(
                      "semester",
                      value === "all" ? "" : value
                    );
                  }}
                >
                  <SelectTrigger id="semester" className="border-zinc-200">
                    <SelectValue placeholder="All Semesters" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Semesters</SelectItem>
                    {SEMESTER_OPTIONS.map((sem) => (
                      <SelectItem key={sem} value={sem}>
                        {sem}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          {/* Group By Filter */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-medium uppercase tracking-wide text-zinc-500">
              Group Summary By
            </h3>
            <div className="flex gap-2">
              {["batch", "department", "semester"].map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => handleFilterChange("groupBy", option)}
                  className={`flex-1 px-3 py-2 rounded-md text-sm font-medium border transition-colors ${
                    filters.groupBy === option
                      ? "bg-zinc-900 text-white border-zinc-900"
                      : "bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50"
                  }`}
                >
                  {option.charAt(0).toUpperCase() + option.slice(1)}
                </button>
              ))}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
