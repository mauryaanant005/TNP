import { useState } from 'react';
import GlobalFilters from './components/GlobalFilters';
import AggregateAnalytics from './components/AggregatedAnalytics';
import StudentAnalytics from './components/StudentAnalytics';
export default function AnalyticsDashboard() {
  const [filters, setFilters] = useState({
    batch: '',
    department: '',
    semester: '',
    groupBy: 'batch',
  });

  return (
    <div className="space-y-5">
      <div className="border-b border-zinc-200 pb-4">
        <h1 className="text-xl font-semibold text-zinc-900">Student Data &amp; Analytics</h1>
        <p className="text-sm text-zinc-500 mt-0.5">
          Filter attendance and training performance metrics across batches, departments, and semesters.
        </p>
      </div>

      <GlobalFilters filters={filters} setFilters={setFilters} />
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
      />
    </div>
  );
}