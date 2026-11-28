import React, { useMemo, useState } from "react";
import {
  Building2,
  Plus,
  Search,
  Edit2,
  Trash2,
  RefreshCw,
  AlertCircle,
  X,
} from "lucide-react";
import toast from "react-hot-toast";
import { CompanyRecord, PlacementReport } from "./types";

interface Props {
  report?: PlacementReport;
  companies: CompanyRecord[];
  onUpdateCompanies: (companies: CompanyRecord[]) => void;
  onCompaniesChangedAndSync?: (companies: CompanyRecord[]) => Promise<void> | void;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  forceShowAll?: boolean;
}

const DEFAULT_BASE_YEARS = ["2019", "2020", "2021", "2022", "2023", "2024"];

export const ListOfCompanyTab: React.FC<Props> = ({
  report,
  companies,
  onUpdateCompanies,
  onCompaniesChangedAndSync,
  loading,
  error,
  onRetry,
  forceShowAll = false,
}) => {
  const activeBatch = report?.batch || "2027";
  const activeProgram = report?.program || "All";

  const batchYears = useMemo(() => {
    const yearSet = new Set<string>(DEFAULT_BASE_YEARS);
    yearSet.add(activeBatch);
    for (const c of companies) {
      for (const k of Object.keys(c.batch_data || {})) {
        if (/^\d{4}$/.test(k.trim())) {
          yearSet.add(k.trim());
        }
      }
    }
    return Array.from(yearSet).sort((a, b) => Number(a) - Number(b));
  }, [companies, activeBatch]);

  const [searchQuery, setSearchQuery] = useState("");
  const [mncFilter, setMncFilter] = useState<"ALL" | "MNCs" | "Indian Company">(
    "ALL"
  );
  const [onlyCurrentBatch, setOnlyCurrentBatch] = useState(false);
  const [page, setPage] = useState(1);
  const [showAllRows, setShowAllRows] = useState(false);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [formData, setFormData] = useState<CompanyRecord>(() => ({
    company_name: "",
    first_visit_year: activeBatch,
    mnc_status: "Indian Company",
    criteria_yes_no: "Yes",
    technical_yes_no: "Yes",
    batch_data: { [activeBatch]: "0" },
    notes: "",
    is_current_batch: true,
  }));

  const filtered = useMemo(() => {
    return companies.filter((c) => {
      if (
        searchQuery.trim() &&
        !c.company_name.toLowerCase().includes(searchQuery.trim().toLowerCase())
      ) {
        return false;
      }
      if (mncFilter !== "ALL" && c.mnc_status !== mncFilter) {
        return false;
      }
      if (onlyCurrentBatch) {
        const val = String(c.batch_data?.[activeBatch] ?? "").trim();
        const up = val.toUpperCase();
        if (
          !c.is_current_batch &&
          (!val || up === "—" || up === "-" || up === "0" || up === "NV" || up === "NA")
        ) {
          return false;
        }
      }
      return true;
    });
  }, [companies, searchQuery, mncFilter, onlyCurrentBatch, activeBatch]);

  const pageSize = 50;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visibleRows =
    forceShowAll || showAllRows || filtered.length <= pageSize
      ? filtered
      : filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  // Batch summary totals matching Excel footer
  const batchTotals = useMemo(() => {
    const visitedCounts: Record<string, number> = {};
    const placementSums: Record<string, number> = {};
    for (const y of batchYears) {
      visitedCounts[y] = 0;
      placementSums[y] = 0;
    }
    let visitedCurrentBatch = 0;
    let visitedTwiceCurrent = 0;

    for (const c of companies) {
      for (const y of batchYears) {
        const raw = String(c.batch_data?.[y] ?? "").trim();
        const up = raw.toUpperCase();
        if (raw && up !== "—" && up !== "-" && up !== "0" && up !== "NV" && up !== "NA") {
          visitedCounts[y] += 1;
          const num = Number(raw);
          if (!Number.isNaN(num)) {
            placementSums[y] += num;
          }
          if (y === activeBatch) {
            visitedCurrentBatch += 1;
            const prevVisited = batchYears.some((py) => {
              if (py === activeBatch) return false;
              const pv = String(c.batch_data?.[py] ?? "").trim().toUpperCase();
              return pv !== "" && pv !== "—" && pv !== "-" && pv !== "0" && pv !== "NV" && pv !== "NA";
            });
            if (prevVisited) {
              visitedTwiceCurrent += 1;
            }
          }
        }
      }
    }
    return { visitedCounts, placementSums, visitedCurrentBatch, visitedTwiceCurrent };
  }, [companies, batchYears, activeBatch]);

  const openAddModal = () => {
    setEditingIndex(null);
    const defaultBatchData: Record<string, string> = {};
    for (const y of batchYears) {
      defaultBatchData[y] = y === activeBatch ? "1" : "—";
    }
    setFormData({
      report: report?.id ?? null,
      company_name: "",
      first_visit_year: activeBatch,
      mnc_status: "Indian Company",
      criteria_yes_no: "Yes",
      technical_yes_no: "Yes",
      batch_data: defaultBatchData,
      notes: "",
      is_current_batch: true,
    });
    setIsModalOpen(true);
  };

  const openEditModal = (company: CompanyRecord) => {
    const idx = companies.indexOf(company);
    setEditingIndex(idx);
    setFormData({
      ...company,
      batch_data: { ...(company.batch_data || {}) },
    });
    setIsModalOpen(true);
  };

  const handleSaveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.company_name.trim()) {
      toast.error("Company name is required.");
      return;
    }
    const curVal = String(formData.batch_data?.[activeBatch] ?? "").trim();
    const cleaned: CompanyRecord = {
      ...formData,
      report: report?.id ?? formData.report ?? null,
      company_name: formData.company_name.trim(),
      notes: (formData.notes || "").trim(),
      is_current_batch:
        Boolean(curVal && curVal !== "—" && curVal !== "0") ||
        formData.is_current_batch,
    };

    const next =
      editingIndex !== null && editingIndex >= 0
        ? companies.map((item, i) => (i === editingIndex ? cleaned : item))
        : [cleaned, ...companies];

    onUpdateCompanies(next);
    if (onCompaniesChangedAndSync) {
      await onCompaniesChangedAndSync(next);
    }
    toast.success(
      editingIndex !== null ? "Company details updated." : "Company & details added."
    );
    setIsModalOpen(false);
  };

  const handleDeleteCompany = async (company: CompanyRecord) => {
    const next = companies.filter((c) => c !== company);
    onUpdateCompanies(next);
    if (onCompaniesChangedAndSync) {
      await onCompaniesChangedAndSync(next);
    }
    toast.success(`Removed "${company.company_name}".`);
  };

  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-white p-8 text-center">
        <AlertCircle className="mx-auto mb-2 h-8 w-8 text-red-500" />
        <p className="text-sm font-semibold text-slate-800">{error}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-3 inline-flex items-center gap-1.5 rounded bg-[#0059b3] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#153f74]"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Official Sheet 3 Document Card */}
      <div className="official-doc-card rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        {/* Official TCET Header Block */}
        <div className="border border-slate-300 rounded-md overflow-hidden">
          <div className="bg-slate-50 px-4 py-2 text-center border-b border-slate-300">
            <h2 className="text-base font-extrabold tracking-wider text-slate-900">
              TCET — Training &amp; Placement Cell
            </h2>
            <p className="text-xs font-bold text-[#153f74] mt-0.5">
              List of Company &amp; Batch-wise Placement Record ({activeProgram} — {activeBatch} Batch)
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-1.5 text-[11px] font-semibold text-slate-700 bg-white">
            <span>Doc Code: TCET/T&amp;P/FRM/IP-06/11</span>
            <span>Revision: {report?.revision || "B"}</span>
            <span>
              Total Companies Visited ({activeBatch}):{" "}
              <strong className="text-[#0059b3]">
                {batchTotals.visitedCurrentBatch}
              </strong>
            </span>
          </div>
        </div>

        {/* Search, Filters & Single Company Manual Add */}
        <div className="flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative min-w-[220px] max-w-xs flex-1">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search company name..."
                className="w-full rounded-md border border-slate-300 pl-8 pr-3 py-1.5 text-xs focus:border-[#0059b3] focus:outline-none"
              />
            </div>

            <select
              value={mncFilter}
              onChange={(e) => {
                setMncFilter(e.target.value as any);
                setPage(1);
              }}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-[#0059b3] focus:outline-none"
            >
              <option value="ALL">All Types (MNC &amp; Indian)</option>
              <option value="MNCs">MNCs Only</option>
              <option value="Indian Company">Indian Companies Only</option>
            </select>

            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyCurrentBatch}
                onChange={(e) => {
                  setOnlyCurrentBatch(e.target.checked);
                  setPage(1);
                }}
                className="rounded border-slate-300 text-[#0059b3] focus:ring-[#0059b3]"
              />
              Visited in {activeBatch} only
            </label>
          </div>

          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0059b3] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#153f74] shadow-sm"
          >
            <Plus className="h-3.5 w-3.5" /> Add Company &amp; Details
          </button>
        </div>

        {/* Company Table */}
        {loading ? (
          <div className="rounded-md border border-slate-300 bg-slate-50/50 py-10 px-4 text-center text-xs text-slate-500">
            <RefreshCw className="mx-auto mb-1.5 h-5 w-5 animate-spin text-[#0059b3]" />
            Loading company records...
          </div>
        ) : visibleRows.length === 0 ? (
          <div className="rounded-md border border-slate-300 bg-slate-50/50 py-10 px-4 text-center text-xs text-slate-500">
            <Building2 className="mx-auto mb-1.5 h-6 w-6 text-slate-300" />
            No company records found for {activeProgram} ({activeBatch}). Click{" "}
            <strong>Add Single Company</strong> or upload the Master Database.
          </div>
        ) : (
        <div className="overflow-x-auto rounded-md border border-slate-300">
          <table className="w-full text-[11px] official-excel-table">
            <thead>
              <tr className="bg-[#e8f0fe] text-slate-900">
                <th rowSpan={2} className="w-10 text-center">
                  Sr. No.
                </th>
                <th rowSpan={2} className="text-left min-w-[200px]">
                  Name of the Company
                </th>
                <th rowSpan={2} className="w-20 text-center">
                  First Visit Year
                </th>
                <th rowSpan={2} className="w-28 text-center">
                  MNCs / Indian Company
                </th>
                <th colSpan={2} className="text-center">
                  Placement Criteria
                </th>
                <th colSpan={batchYears.length} className="text-center">
                  Placement Statistics — Year-wise Selections
                </th>
                <th rowSpan={2} className="text-left min-w-[140px]">
                  Details / Notes
                </th>
                <th rowSpan={2} className="w-16 text-center no-print">
                  Actions
                </th>
              </tr>
              <tr className="bg-slate-100 text-slate-700">
                <th className="w-16 text-center">Criteria (Y/N)</th>
                <th className="w-16 text-center">Tech (Y/N)</th>
                {batchYears.map((y) => (
                  <th
                    key={y}
                    className={`w-16 text-center ${
                      y === activeBatch ? "bg-blue-100 text-[#153f74]" : ""
                    }`}
                  >
                    {y}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((c, idx) => {
                  const displayIndex =
                    forceShowAll || showAllRows
                      ? idx + 1
                      : (safePage - 1) * pageSize + idx + 1;
                  return (
                    <tr
                      key={c.id ?? `${c.company_name}-${idx}`}
                      className="hover:bg-blue-50/40"
                    >
                      <td className="text-center font-medium text-slate-600">
                        {displayIndex}
                      </td>
                      <td className="font-semibold text-slate-900">
                        {c.company_name}
                      </td>
                      <td className="text-center text-slate-700">
                        {c.first_visit_year || "—"}
                      </td>
                      <td className="text-center">
                        {c.mnc_status ? (
                          <span
                            className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                              c.mnc_status === "MNCs"
                                ? "bg-blue-50 text-[#153f74]"
                                : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {c.mnc_status}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="text-center">{c.criteria_yes_no || "—"}</td>
                      <td className="text-center">{c.technical_yes_no || "—"}</td>
                      {batchYears.map((y) => {
                        const rawVal = c.batch_data?.[y] || "—";
                        const upVal = rawVal.toUpperCase();
                        const hasPlacement =
                          rawVal !== "—" &&
                          rawVal !== "-" &&
                          rawVal !== "0" &&
                          rawVal !== "" &&
                          upVal !== "NV" &&
                          upVal !== "NA";
                        return (
                          <td
                            key={y}
                            className={`text-center ${
                              y === activeBatch
                                ? hasPlacement
                                  ? "bg-emerald-50 font-bold text-emerald-800"
                                  : "bg-blue-50/30 font-medium text-slate-500"
                                : hasPlacement
                                ? "font-semibold text-slate-800"
                                : "text-slate-400"
                            }`}
                          >
                            {rawVal}
                          </td>
                        );
                      })}
                      <td className="text-slate-600 text-[10px] max-w-[180px] truncate" title={c.notes || ""}>
                        {c.notes || "—"}
                      </td>
                      <td className="text-center no-print">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(c)}
                            className="rounded bg-transparent p-1 text-slate-500 hover:bg-blue-50 hover:text-[#0059b3]"
                            title="Edit company"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCompany(c)}
                            className="rounded bg-transparent p-1 text-slate-500 hover:bg-red-50 hover:text-red-600"
                            title="Delete company"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
            {companies.length > 0 && (
              <tfoot>
                <tr className="bg-slate-100 font-bold text-slate-900">
                  <td colSpan={6} className="text-right pr-3">
                    No of Company Visited (per Batch)
                  </td>
                  {batchYears.map((y) => (
                    <td key={y} className="text-center text-[#153f74]">
                      {batchTotals.visitedCounts[y] || 0}
                    </td>
                  ))}
                  <td className="no-print" />
                </tr>
                <tr className="bg-slate-50 font-bold text-slate-800">
                  <td colSpan={6} className="text-right pr-3">
                    Total Offers / Students Placed
                  </td>
                  {batchYears.map((y) => (
                    <td key={y} className="text-center text-emerald-800">
                      {batchTotals.placementSums[y] || 0}
                    </td>
                  ))}
                  <td className="no-print" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        )}

        {/* Pagination Controls on Screen */}
        {!forceShowAll && filtered.length > pageSize && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 no-print">
            <span>
              Showing {visibleRows.length} of {filtered.length} companies
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAllRows((prev) => !prev)}
                className="rounded border border-slate-300 bg-white px-2.5 py-1 hover:bg-slate-50"
              >
                {showAllRows ? "Paginate (50/page)" : "Show All Rows"}
              </button>
              {!showAllRows && (
                <>
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <span className="font-semibold">
                    Page {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 disabled:opacity-40"
                  >
                    Next
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* Excel Footer Note + Signatories */}
        <div className="grid grid-cols-1 gap-3 border-t border-slate-200 pt-3 text-xs sm:grid-cols-4">
          <div className="rounded border border-slate-200 bg-slate-50 p-2.5">
            <p className="text-[11px] font-semibold text-slate-500">
              Companies Visited ({activeBatch})
            </p>
            <p className="text-base font-bold text-[#153f74]">
              {batchTotals.visitedCurrentBatch}
            </p>
          </div>
          <div className="rounded border border-slate-200 bg-slate-50 p-2.5">
            <p className="text-[11px] font-semibold text-slate-500">
              Visited Twice / Repeat Partners
            </p>
            <p className="text-base font-bold text-[#0059b3]">
              {batchTotals.visitedTwiceCurrent}
            </p>
          </div>
          <div className="rounded border border-slate-200 bg-slate-50 p-2.5 sm:col-span-2 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-slate-500">Prepared By</p>
              <p className="font-bold text-slate-800">
                {report?.signatories?.clerk?.name || "Rajesh Singh"} (
                {report?.signatories?.clerk?.designation || "Sr.Clerk"})
              </p>
            </div>
            <div className="text-right">
              <p className="text-[11px] font-semibold text-slate-500">Approved By</p>
              <p className="font-bold text-slate-800">
                {report?.signatories?.dean?.name || "Dr. Zahir Aalam"} (
                {report?.signatories?.dean?.designation || "Dean(TP&IL)"})
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Add / Edit Single Company Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/50 p-4 no-print">
          <div className="w-full max-w-xl overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between bg-[#153f74] px-4 py-3 text-white">
              <h3 className="text-sm font-bold">
                {editingIndex !== null ? "Edit Company Record" : "Add Single Company Record"}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="rounded bg-transparent p-1 text-white hover:bg-white/15"
                aria-label="Close company modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCompany} className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Company Name *
                </label>
                <input
                  type="text"
                  required
                  value={formData.company_name}
                  onChange={(e) =>
                    setFormData((p) => ({ ...p, company_name: e.target.value }))
                  }
                  placeholder="e.g. Infosys Limited"
                  className="w-full rounded border border-slate-300 px-2.5 py-1.5 focus:border-[#0059b3] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    First Visit Year
                  </label>
                  <input
                    type="text"
                    value={formData.first_visit_year}
                    onChange={(e) =>
                      setFormData((p) => ({
                        ...p,
                        first_visit_year: e.target.value,
                      }))
                    }
                    className="w-full rounded border border-slate-300 px-2 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Company Type
                  </label>
                  <select
                    value={formData.mnc_status}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, mnc_status: e.target.value }))
                    }
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    <option value="MNCs">MNCs</option>
                    <option value="Indian Company">Indian Company</option>
                    <option value="">Unspecified</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Criteria
                  </label>
                  <select
                    value={formData.criteria_yes_no}
                    onChange={(e) =>
                      setFormData((p) => ({
                        ...p,
                        criteria_yes_no: e.target.value,
                      }))
                    }
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    <option value="Yes">Yes</option>
                    <option value="No">No</option>
                    <option value="">—</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Technical Test
                  </label>
                  <select
                    value={formData.technical_yes_no}
                    onChange={(e) =>
                      setFormData((p) => ({
                        ...p,
                        technical_yes_no: e.target.value,
                      }))
                    }
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    <option value="Yes">Yes</option>
                    <option value="No">No</option>
                    <option value="">—</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">
                  Selections by Batch Year (enter count or &ldquo;In Process&rdquo; / &ldquo;—&rdquo;)
                </label>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {batchYears.map((y) => (
                    <div key={y}>
                      <span className="block text-[10px] font-bold text-slate-500">
                        {y}
                      </span>
                      <input
                        type="text"
                        value={formData.batch_data?.[y] ?? ""}
                        onChange={(e) =>
                          setFormData((p) => ({
                            ...p,
                            batch_data: {
                              ...(p.batch_data || {}),
                              [y]: e.target.value,
                            },
                          }))
                        }
                        placeholder="0 or —"
                        className="w-full rounded border border-slate-300 px-2 py-1"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Company Details / Notes (Role, Package LPA, Drive Info)
                </label>
                <textarea
                  rows={2}
                  value={formData.notes || ""}
                  onChange={(e) =>
                    setFormData((p) => ({ ...p, notes: e.target.value }))
                  }
                  placeholder="e.g. Software Engineer — 6.5 LPA, On-Campus Pool Drive"
                  className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-slate-900 bg-white focus:border-[#0059b3] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="rounded border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded bg-[#0059b3] px-4 py-1.5 font-semibold text-white hover:bg-[#153f74]"
                >
                  {editingIndex !== null ? "Update Company" : "Add Company"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
