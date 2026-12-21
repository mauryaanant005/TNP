import React, { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

interface Category {
  category_name: string;
  marks: number;
}

interface TrainingTypeData {
  training_type: string;
  categories: Category[];
  semester: string;
  date?: string | null;
}

interface StudentPerformance {
  uid: string;
  training_performance: TrainingTypeData[];
}

const calculateAverage = (categories: Category[]): number => {
  if (!categories || categories.length === 0) return 0;
  const total = categories.reduce((sum, cat) => sum + Number(cat.marks || 0), 0);
  return parseFloat((total / categories.length).toFixed(2));
};

const formatDate = (dateString?: string | null) => {
  if (!dateString) return "—";
  const d = new Date(dateString);
  if (Number.isNaN(d.getTime())) return dateString;
  return d.toLocaleDateString("en-IN", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
};

const StudentTrainingPerformance: React.FC = () => {
  const [performance, setPerformance] = useState<StudentPerformance | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const fetchPerformance = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await apiFetch("/api/student/training-performance/", {
          method: "GET",
          credentials: "include",
          headers: { Accept: "application/json" },
        });

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || `Failed to load performance (${res.status})`);
        }

        const data = await res.json();
        if (!cancelled) {
          if (data && Array.isArray(data.training_performance) && data.training_performance.length > 0) {
            setPerformance(data);
          } else {
            setPerformance({ uid: data?.uid || "", training_performance: [] });
          }
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load training performance."
          );
          setPerformance(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchPerformance();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-zinc-200 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-zinc-900">Training Performance</h1>
          <p className="text-sm text-zinc-500 mt-0.5">
            Category-wise scores across Aptitude, Technical, and Coding assessments.
          </p>
        </div>
        {performance?.uid && (
          <Badge variant="outline" className="border-zinc-200 text-zinc-700 font-medium">
            UID: {performance.uid}
          </Badge>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-lg border border-zinc-200 py-12 text-center text-sm text-zinc-500">
          Loading training performance...
        </div>
      ) : !performance || performance.training_performance.length === 0 ? (
        <div className="rounded-lg border border-zinc-200 py-12 text-center bg-white">
          <p className="text-sm font-medium text-zinc-800">
            No training performance records yet
          </p>
          <p className="text-xs text-zinc-500 mt-1">
            Your scores will appear here once uploaded by your program coordinator.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {performance.training_performance.map((item, idx) => {
            const avg = calculateAverage(item.categories);
            const passing = avg >= 75;
            return (
              <div
                key={idx}
                className="rounded-lg border border-zinc-200 bg-white overflow-hidden"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-zinc-200 bg-zinc-50/70">
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-900 uppercase tracking-wide">
                      {item.training_type} Assessment
                    </h2>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      {item.semester || "Semester N/A"} · {formatDate(item.date)}
                    </p>
                  </div>
                  <Badge
                    variant="outline"
                    className={
                      passing
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200 font-semibold"
                        : "bg-red-50 text-red-700 border-red-200 font-semibold"
                    }
                  >
                    Avg: {avg}%
                  </Badge>
                </div>

                <Table>
                  <TableHeader className="bg-white">
                    <TableRow className="border-b border-zinc-200">
                      <TableHead className="font-semibold text-zinc-700">Category</TableHead>
                      <TableHead className="font-semibold text-zinc-700 text-right w-32">
                        Marks
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {item.categories.map((cat, cIdx) => (
                      <TableRow key={cIdx} className="border-b border-zinc-100 last:border-b-0">
                        <TableCell className="text-zinc-800">{cat.category_name}</TableCell>
                        <TableCell className="text-right font-medium text-zinc-900">
                          {cat.marks}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter className="bg-zinc-50">
                    <TableRow>
                      <TableCell className="font-semibold text-zinc-900">Average</TableCell>
                      <TableCell
                        className={`text-right font-semibold ${
                          passing ? "text-emerald-700" : "text-red-700"
                        }`}
                      >
                        {avg}%
                      </TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default StudentTrainingPerformance;
