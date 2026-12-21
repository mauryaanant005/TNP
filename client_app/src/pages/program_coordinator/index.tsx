import { useState } from "react";
import GlobalFilters, { AnalyticsFilters } from "./components/GlobalFilters";
import AggregateAnalytics from "./components/AggregatedAnalytics";
import StudentAnalytics from "./components/StudentAnalytics";

const DEFAULT_FILTERS: AnalyticsFilters = {
  batch: "",
  department: "",
  semester: "",
  groupBy: "batch",
  search: "",
};

export default function AnalyticsDashboard() {
  const [filters, setFilters] = useState<AnalyticsFilters>(DEFAULT_FILTERS);

  return (
    <div className="space-y-6">
      <div className="border-b border-zinc-200 pb-3">
        <h1 className="text-xl font-semibold text-zinc-900">Student Data</h1>
        <p className="text-sm text-zinc-500 mt-0.5">
          Filter attendance and training scores by batch, department, or semester.
        </p>
      </div>

      <GlobalFilters
        filters={filters}
        setFilters={setFilters}
        onReset={() => setFilters(DEFAULT_FILTERS)}
      />

      <AggregateAnalytics
        groupBy={filters.groupBy}
        batch={filters.batch}
        department={filters.department}
        semester={filters.semester}
      />

      <StudentAnalytics
        batch={filters.batch}
        department={filters.department}
        semester={filters.semester}
        search={filters.search}
      />
    </div>
  );
}
