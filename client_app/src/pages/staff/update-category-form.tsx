import React, { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { RefreshCw, RotateCcw, Search } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { getCookie } from "@/utils";

interface CategorySummary {
  "Category 1": number;
  "Category 2": number;
  "Category 3": number;
  "No category": number;
  total: number;
}

interface PreviewStudent {
  id: string;
  uid: string;
  full_name: string;
  department: string;
  academic_year: string;
  cgpa: number | null;
  academic_attendance: number | null;
  training_attendance: number;
  training_performance: number;
  current_category: string;
}

interface CategoryResponse {
  batches: string[];
  selected_batch: string;
  departments: string[];
  category_summary: CategorySummary;
  total_evaluated: number;
  matched_count: number;
  preview: PreviewStudent[];
}

const CATEGORY_OPTIONS = [
  "Category 1",
  "Category 2",
  "Category 3",
  "No category",
] as const;

const EMPTY_SUMMARY: CategorySummary = {
  "Category 1": 0,
  "Category 2": 0,
  "Category 3": 0,
  "No category": 0,
  total: 0,
};

const BatchCategorizer: React.FC = () => {
  const [batches, setBatches] = useState<string[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [customBatchMode, setCustomBatchMode] = useState(false);

  const [batch, setBatch] = useState("");
  const [department, setDepartment] = useState("ALL");
  const [cgpa, setCgpa] = useState("0");
  const [academicAttendance, setAcademicAttendance] = useState("0");
  const [trainingAttendance, setTrainingAttendance] = useState("0");
  const [trainingPerformance, setTrainingPerformance] = useState("0");
  const [targetCategory, setTargetCategory] = useState<string>("Category 1");

  const [summary, setSummary] = useState<CategorySummary>(EMPTY_SUMMARY);
  const [previewRows, setPreviewRows] = useState<PreviewStudent[]>([]);
  const [totalEvaluated, setTotalEvaluated] = useState(0);
  const [matchedCount, setMatchedCount] = useState(0);

  const [loadingPreview, setLoadingPreview] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const fetchPreview = useCallback(
    async (overrides?: {
      batchVal?: string;
      deptVal?: string;
      cgpaVal?: string;
      acadVal?: string;
      trainAttVal?: string;
      trainPerfVal?: string;
    }) => {
      const b = overrides?.batchVal ?? batch;
      const d = overrides?.deptVal ?? department;
      const c = overrides?.cgpaVal ?? cgpa;
      const aa = overrides?.acadVal ?? academicAttendance;
      const ta = overrides?.trainAttVal ?? trainingAttendance;
      const tp = overrides?.trainPerfVal ?? trainingPerformance;

      const params = new URLSearchParams();
      if (b.trim()) params.set("batch", b.trim());
      if (d && d !== "ALL") params.set("department", d);
      if (c.trim() !== "") params.set("cgpa", c.trim());
      if (aa.trim() !== "") params.set("academic_attendance", aa.trim());
      if (ta.trim() !== "") params.set("training_attendance", ta.trim());
      if (tp.trim() !== "") params.set("training_performance", tp.trim());

      setLoadingPreview(true);
      try {
        const res = await apiFetch(
          `/api/staff/category_update/?${params.toString()}`
        );
        const data: CategoryResponse & { error?: string } = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Unable to evaluate students.");
        }
        setBatches(data.batches || []);
        setDepartments(data.departments || []);
        if (!b.trim() && data.selected_batch) {
          setBatch(data.selected_batch);
        }
        setSummary(data.category_summary || EMPTY_SUMMARY);
        setPreviewRows(data.preview || []);
        setTotalEvaluated(data.total_evaluated || 0);
        setMatchedCount(data.matched_count || 0);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Failed to load student preview.";
        setFeedback({ type: "error", text: msg });
      } finally {
        setLoadingPreview(false);
      }
    },
    [
      batch,
      department,
      cgpa,
      academicAttendance,
      trainingAttendance,
      trainingPerformance,
    ]
  );

  // Initial load of batches and cohort overview
  useEffect(() => {
    void fetchPreview({ batchVal: "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-evaluate automatically when cohort or criteria change
  useEffect(() => {
    if (!batch.trim()) return;
    const timer = window.setTimeout(() => {
      void fetchPreview();
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    batch,
    department,
    cgpa,
    academicAttendance,
    trainingAttendance,
    trainingPerformance,
    fetchPreview,
  ]);

  const handleResetFilters = () => {
    setDepartment("ALL");
    setCgpa("0");
    setAcademicAttendance("0");
    setTrainingAttendance("0");
    setTrainingPerformance("0");
    setFeedback(null);
  };

  const executeUpdate = async () => {
    setConfirmOpen(false);
    setFeedback(null);
    if (!batch.trim()) {
      setFeedback({ type: "error", text: "Please select or enter a batch year." });
      return;
    }

    setSubmitting(true);
    try {
      const response = await apiFetch("/api/staff/category_update/", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": getCookie("csrftoken") || "",
        },
        body: JSON.stringify({
          batch: batch.trim(),
          department,
          cgpa: cgpa.trim() || "0",
          academic_attendance: academicAttendance.trim() || "0",
          training_attendance: trainingAttendance.trim() || "0",
          training_performance: trainingPerformance.trim() || "0",
          category: targetCategory,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        const errMsg = data.error || data.detail || "Something went wrong.";
        setFeedback({ type: "error", text: errMsg });
        toast.error(errMsg);
        return;
      }

      const msg = `Updated ${data.students_updated} student${
        data.students_updated === 1 ? "" : "s"
      } to ${targetCategory}.`;
      setFeedback({ type: "success", text: msg });
      toast.success(msg);
      await fetchPreview();
    } catch {
      setFeedback({ type: "error", text: "Network error occurred." });
      toast.error("Network error occurred.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!batch.trim()) {
      setFeedback({ type: "error", text: "Please select or enter a batch year." });
      return;
    }
    if (matchedCount === 0) {
      setFeedback({
        type: "error",
        text: "No students match the selected thresholds. Adjust criteria before updating.",
      });
      return;
    }
    setConfirmOpen(true);
  };

  return (
    <div className="min-h-screen bg-[#f0f4f8] text-slate-900 pb-10">
      {/* Header Bar */}
      <div className="bg-white border-b border-slate-200 px-5 py-4">
        <div className="max-w-[1320px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-lg font-bold tracking-tight text-slate-900">
            Student Category Assignment
          </h1>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5 text-slate-600" />
              Reset Criteria
            </button>
            <button
              type="button"
              onClick={() => void fetchPreview()}
              disabled={loadingPreview}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-slate-600 ${
                  loadingPreview ? "animate-spin" : ""
                }`}
              />
              Refresh
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-[1320px] mx-auto px-5 mt-5 space-y-5">
        {/* Batch Distribution Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Cohort Students
            </div>
            <div className="mt-1 text-xl font-bold text-slate-900">
              {summary.total}
            </div>
          </div>
          {CATEGORY_OPTIONS.map((cat) => (
            <div
              key={cat}
              className="rounded-lg border border-slate-200 bg-white px-4 py-3"
            >
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                {cat}
              </div>
              <div className="mt-1 text-xl font-bold text-slate-900">
                {summary[cat] ?? 0}
              </div>
            </div>
          ))}
        </div>

        {/* Main 2-Column Content */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Column: Filter & Assign Form */}
          <form
            onSubmit={handleFormSubmit}
            className="lg:col-span-5 rounded-lg border border-slate-200 bg-white p-5 space-y-4"
          >
            <div className="border-b border-slate-100 pb-3">
              <h2 className="text-sm font-bold text-slate-900">
                Filter Criteria &amp; Target Category
              </h2>
            </div>

            {/* Batch + Department */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700">
                    Batch Year
                  </label>
                  {batches.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCustomBatchMode((v) => !v)}
                      className="text-[11px] font-medium text-[#153f74] hover:underline"
                    >
                      {customBatchMode ? "Use List" : "Type Batch"}
                    </button>
                  )}
                </div>
                {batches.length > 0 && !customBatchMode ? (
                  <select
                    name="batch"
                    value={batch}
                    onChange={(e) => setBatch(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-900 focus:border-[#153f74] focus:outline-none"
                    required
                  >
                    {batches.map((b) => (
                      <option key={b} value={b}>
                        Batch {b}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    name="batch"
                    value={batch}
                    onChange={(e) => setBatch(e.target.value)}
                    placeholder="e.g. 2027"
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#153f74] focus:outline-none"
                    required
                  />
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Department Scope
                </label>
                <select
                  name="department"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-900 focus:border-[#153f74] focus:outline-none"
                >
                  <option value="ALL">All Departments</option>
                  {departments.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Numeric Thresholds */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Min CGPA (0–10)
                </label>
                <input
                  type="number"
                  name="cgpa"
                  value={cgpa}
                  onChange={(e) => setCgpa(e.target.value)}
                  step="0.01"
                  min="0"
                  max="10"
                  placeholder="0"
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#153f74] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Min Academic Attendance (%)
                </label>
                <input
                  type="number"
                  name="academic_attendance"
                  value={academicAttendance}
                  onChange={(e) => setAcademicAttendance(e.target.value)}
                  step="0.1"
                  min="0"
                  max="100"
                  placeholder="0"
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#153f74] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Min Training Attendance (%)
                </label>
                <input
                  type="number"
                  name="training_attendance"
                  value={trainingAttendance}
                  onChange={(e) => setTrainingAttendance(e.target.value)}
                  step="0.1"
                  min="0"
                  max="100"
                  placeholder="0"
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#153f74] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Min Training Performance (Avg Marks)
                </label>
                <input
                  type="number"
                  name="training_performance"
                  value={trainingPerformance}
                  onChange={(e) => setTrainingPerformance(e.target.value)}
                  step="0.1"
                  min="0"
                  placeholder="0"
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#153f74] focus:outline-none"
                />
              </div>
            </div>

            {/* Target Category */}
            <div className="border-t border-slate-100 pt-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Assign Matching Students to Category
              </label>
              <select
                name="category"
                value={targetCategory}
                onChange={(e) => setTargetCategory(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-900 focus:border-[#153f74] focus:outline-none"
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void fetchPreview()}
                disabled={loadingPreview || !batch.trim()}
                className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                <Search className="h-3.5 w-3.5 text-slate-600" />
                Preview Matches
              </button>
              <button
                type="submit"
                disabled={submitting || loadingPreview || !batch.trim()}
                className="flex-1 rounded-md bg-[#153f74] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0f2f58] disabled:bg-slate-400 disabled:cursor-not-allowed transition-colors"
              >
                {submitting
                  ? "Updating Students..."
                  : `Update ${matchedCount} Matching Student${
                      matchedCount === 1 ? "" : "s"
                    }`}
              </button>
            </div>

            {feedback && (
              <div
                className={`rounded-md border px-3 py-2 text-xs font-medium ${
                  feedback.type === "success"
                    ? "border-slate-300 bg-slate-50 text-slate-900"
                    : "border-red-300 bg-red-50 text-red-800"
                }`}
              >
                {feedback.text}
              </div>
            )}
          </form>

          {/* Right Column: Live Matching Students Preview Table */}
          <div className="lg:col-span-7 rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Matching Students Preview
                </h2>
                <p className="text-[11px] text-slate-500">
                  {matchedCount} of {totalEvaluated} students in{" "}
                  {batch ? `Batch ${batch}` : "selected batch"}
                  {department !== "ALL" ? ` (${department})` : ""} meet all four
                  thresholds
                  {matchedCount > previewRows.length
                    ? ` (showing first ${previewRows.length})`
                    : ""}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 text-[11px] uppercase tracking-wide text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">UID</th>
                    <th className="px-3 py-2 font-semibold">Student Name</th>
                    <th className="px-3 py-2 font-semibold">Dept</th>
                    <th className="px-3 py-2 font-semibold text-right">CGPA</th>
                    <th className="px-3 py-2 font-semibold text-right">Acad. %</th>
                    <th className="px-3 py-2 font-semibold text-right">Train. %</th>
                    <th className="px-3 py-2 font-semibold text-right">Marks</th>
                    <th className="px-3 py-2 font-semibold">Current</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingPreview ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="px-4 py-10 text-center text-slate-500"
                      >
                        Evaluating cohort metrics...
                      </td>
                    </tr>
                  ) : previewRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="px-4 py-10 text-center text-slate-500"
                      >
                        No students matched the current thresholds.
                      </td>
                    </tr>
                  ) : (
                    previewRows.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                          {row.uid}
                        </td>
                        <td className="px-3 py-2 font-medium text-slate-900">
                          {row.full_name || "—"}
                        </td>
                        <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                          {row.department}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-slate-800">
                          {row.cgpa != null ? row.cgpa.toFixed(2) : "—"}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-slate-800">
                          {row.academic_attendance != null
                            ? `${row.academic_attendance.toFixed(1)}%`
                            : "—"}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-slate-800">
                          {row.training_attendance.toFixed(1)}%
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-slate-800">
                          {row.training_performance.toFixed(1)}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <span className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-800">
                            {row.current_category}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* Confirmation Dialog */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-5 shadow-lg space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              Confirm Category Update
            </h3>
            <p className="text-xs text-slate-700 leading-relaxed">
              Assign{" "}
              <strong>
                {matchedCount} matching student{matchedCount === 1 ? "" : "s"}
              </strong>{" "}
              in <strong>Batch {batch}</strong>
              {department !== "ALL" ? ` (${department})` : ""} to{" "}
              <strong>{targetCategory}</strong>?
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void executeUpdate()}
                className="rounded-md bg-[#153f74] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0f2f58]"
              >
                Confirm Update
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default BatchCategorizer;
