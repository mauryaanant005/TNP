import React, { useMemo, useState } from "react";
import { Plus, Trash2, Edit3, Check, X, Search } from "lucide-react";
import toast from "react-hot-toast";
import { TcetFormFooter, TcetFormHeader } from "./TcetReportChrome";
import {
  CompanyRecord,
  getReportExtraMeta,
  PlacementReport,
} from "./types";

interface Props {
  report?: PlacementReport;
  companies: CompanyRecord[];
  onUpdateCompanies: (companies: CompanyRecord[]) => void;
  onCompaniesChangedAndSync?: (
    companies: CompanyRecord[]
  ) => Promise<void> | void;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  forceShowAll?: boolean;
}

export const ListOfCompanyTab: React.FC<Props> = ({
  report,
  companies,
  onUpdateCompanies,
  onCompaniesChangedAndSync,
  loading = false,
  error = null,
  onRetry,
  forceShowAll = false,
}) => {
  const extra = report ? getReportExtraMeta(report) : {};
  const sheetMeta = extra.sheet_refs?.company_list;
  const activeBatch = report?.batch || "2025";

  const [searchTerm, setSearchTerm] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "visited" | "nv">("all");
  const [showMetaCols, setShowMetaCols] = useState(false);
  const [showAllYears, setShowAllYears] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [draftCo, setDraftCo] = useState<CompanyRecord | null>(null);
  const [addingNew, setAddingNew] = useState(false);
  const [newCo, setNewCo] = useState<CompanyRecord>({
    company_name: "",
    first_visit_year: activeBatch,
    mnc_status: "",
    criteria_yes_no: "Yes",
    technical_yes_no: "Yes",
    batch_data: { [activeBatch]: "0" },
    is_current_batch: true,
  });

  const displayYears = useMemo(() => {
    const discovered = new Set<string>();
    companies.forEach((c) => {
      Object.keys(c.batch_data || {}).forEach((y) => {
        if (/^\d{4}$/.test(y)) discovered.add(y);
      });
    });
    if (activeBatch) discovered.add(activeBatch);
    const allSorted = Array.from(discovered).sort();

    if (showAllYears || allSorted.length <= 5) {
      return allSorted;
    }
    // Official compact Print-2025 years (2021..2025, or last 5 years up to activeBatch)
    if (activeBatch === "2025" && allSorted.includes("2021")) {
      return ["2021", "2022", "2023", "2024", "2025"];
    }
    return allSorted.slice(-5);
  }, [companies, activeBatch, showAllYears]);

  const filteredCompanies = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return companies.filter((c) => {
      const val = String((c.batch_data || {})[activeBatch] ?? "—").trim();
      const isVisited =
        c.is_current_batch || !["", "—", "-", "NV"].includes(val.toUpperCase());

      if (!forceShowAll) {
        if (filterMode === "visited" && !isVisited) return false;
        if (filterMode === "nv" && isVisited) return false;
      }
      if (!q) return true;
      return (
        c.company_name.toLowerCase().includes(q) ||
        (c.mnc_status || "").toLowerCase().includes(q) ||
        (c.first_visit_year || "").toLowerCase().includes(q)
      );
    });
  }, [companies, searchTerm, filterMode, activeBatch, forceShowAll]);

  const commitCompanies = async (next: CompanyRecord[]) => {
    onUpdateCompanies(next);
    if (onCompaniesChangedAndSync) {
      await onCompaniesChangedAndSync(next);
    }
  };

  const handleSaveEdit = async (origName: string, idxInAll: number) => {
    if (!draftCo || !draftCo.company_name.trim()) {
      toast.error("Company Name is required.");
      return;
    }
    const next = companies.map((c, idx) =>
      idx === idxInAll && c.company_name === origName ? draftCo : c
    );
    setEditingIdx(null);
    setDraftCo(null);
    await commitCompanies(next);
    toast.success("Company record updated.");
  };

  const handleDelete = async (idxInAll: number) => {
    const next = companies.filter((_, idx) => idx !== idxInAll);
    await commitCompanies(next);
    toast.success("Company record removed.");
  };

  const handleAddCompany = async () => {
    if (!newCo.company_name.trim()) {
      toast.error("Please enter a company name.");
      return;
    }
    const bVal = String((newCo.batch_data || {})[activeBatch] ?? "0").trim();
    const record: CompanyRecord = {
      ...newCo,
      company_name: newCo.company_name.trim(),
      is_current_batch: !["", "—", "-", "NV"].includes(bVal.toUpperCase()),
    };
    const next = [...companies, record];
    setAddingNew(false);
    setNewCo({
      company_name: "",
      first_visit_year: activeBatch,
      mnc_status: "",
      criteria_yes_no: "Yes",
      technical_yes_no: "Yes",
      batch_data: { [activeBatch]: "0" },
      is_current_batch: true,
    });
    await commitCompanies(next);
    toast.success("Added company record.");
  };

  if (loading) {
    return (
      <div className="bg-white border border-slate-300 p-10 text-center text-xs text-slate-500">
        Loading company placement records...
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white border border-red-200 p-6 text-center text-xs text-red-700 space-y-2">
        <div>{error}</div>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="px-3 py-1 rounded border border-red-300 bg-white text-red-800 hover:bg-red-50"
          >
            Retry
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="bg-white border border-slate-300 shadow-sm p-4 sm:p-6 print:border-0 print:shadow-none print:p-0">
      {/* Screen Controls */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 no-print">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search company..."
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md w-52 focus:outline-none focus:border-slate-600"
            />
          </div>

          <select
            value={filterMode}
            onChange={(e) =>
              setFilterMode(e.target.value as "all" | "visited" | "nv")
            }
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-800"
          >
            <option value="all">All Visible ({companies.length})</option>
            <option value="visited">Visited in {activeBatch}</option>
            <option value="nv">Not Visited in {activeBatch} (NV)</option>
          </select>

          <span className="text-xs text-slate-500 ml-1">
            Showing {filteredCompanies.length} companies
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAllYears((v) => !v)}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md border ${
              showAllYears
                ? "border-slate-800 bg-slate-800 text-white"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {showAllYears ? "Official 5 Years" : "All Batch Years"}
          </button>

          <button
            type="button"
            onClick={() => setShowMetaCols((v) => !v)}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md border ${
              showMetaCols
                ? "border-slate-800 bg-slate-800 text-white"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {showMetaCols ? "Hide Company Meta" : "Show Meta Cols"}
          </button>

          <button
            type="button"
            onClick={() => {
              setEditMode((v) => !v);
              setEditingIdx(null);
              setDraftCo(null);
            }}
            className={`flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border ${
              editMode
                ? "border-slate-800 bg-slate-800 text-white"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <Edit3 className="h-3.5 w-3.5" />
            {editMode ? "Done Editing" : "Edit Rows"}
          </button>

          <button
            type="button"
            onClick={() => setAddingNew(true)}
            className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-md border border-slate-800 bg-white text-slate-900 hover:bg-slate-100"
          >
            <Plus className="h-3.5 w-3.5" /> Add Company
          </button>
        </div>
      </div>

      {/* Add Company Inline Box */}
      {addingNew && (
        <div className="mb-4 p-3 border border-slate-300 bg-slate-50 rounded-md no-print">
          <div className="text-xs font-semibold text-slate-800 mb-2">
            Add Company to List ({activeBatch} Batch)
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
            <input
              type="text"
              placeholder="Name of the Company *"
              value={newCo.company_name}
              onChange={(e) =>
                setNewCo({ ...newCo, company_name: e.target.value })
              }
              className="border border-slate-300 rounded px-2 py-1 bg-white sm:col-span-2"
            />
            <input
              type="text"
              placeholder="First Visit Year (e.g. 2025)"
              value={newCo.first_visit_year}
              onChange={(e) =>
                setNewCo({ ...newCo, first_visit_year: e.target.value })
              }
              className="border border-slate-300 rounded px-2 py-1 bg-white"
            />
            <select
              value={newCo.mnc_status}
              onChange={(e) =>
                setNewCo({
                  ...newCo,
                  mnc_status: e.target.value as CompanyRecord["mnc_status"],
                })
              }
              className="border border-slate-300 rounded px-2 py-1 bg-white"
            >
              <option value="">MNC / Indian</option>
              <option value="MNCs">MNCs</option>
              <option value="Indian Company">Indian Company</option>
            </select>
            <input
              type="text"
              placeholder={`${activeBatch} Count / Status`}
              value={(newCo.batch_data || {})[activeBatch] ?? ""}
              onChange={(e) =>
                setNewCo({
                  ...newCo,
                  batch_data: {
                    ...newCo.batch_data,
                    [activeBatch]: e.target.value,
                  },
                })
              }
              className="border border-slate-300 rounded px-2 py-1 bg-white"
            />
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleAddCompany}
                className="px-3 py-1 bg-slate-900 text-white font-semibold rounded hover:bg-slate-800"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setAddingNew(false)}
                className="px-2.5 py-1 border border-slate-300 bg-white rounded hover:bg-slate-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Official Header matching TCET/T&P/FRM/IP-06/11 */}
      <TcetFormHeader
        formCode={sheetMeta?.code || "TCET/T&P/FRM/IP-06/11"}
        refNo={sheetMeta?.ref || report?.report_no || ""}
        title={sheetMeta?.title || "(Batch-wise & Company-wise Placement Record)"}
        revision={sheetMeta?.revision || report?.revision || "A"}
        dateStr={sheetMeta?.date || report?.report_date || ""}
      />

      <div className="overflow-x-auto print:overflow-visible">
        <table className="tcet-official-table w-full text-[11px] text-slate-900">
          <thead>
            <tr className="bg-slate-100 font-bold text-center">
              <th rowSpan={2} className="border border-slate-800 px-2 py-1 w-12">
                Sr. No.
              </th>
              <th
                rowSpan={2}
                className="border border-slate-800 px-2 py-1 text-left min-w-[240px]"
              >
                Name of the Company
              </th>
              {showMetaCols && (
                <>
                  <th rowSpan={2} className="border border-slate-800 px-1.5 py-1">
                    First Visit
                  </th>
                  <th rowSpan={2} className="border border-slate-800 px-1.5 py-1">
                    MNC / Indian
                  </th>
                  <th rowSpan={2} className="border border-slate-800 px-1.5 py-1">
                    Criteria
                  </th>
                  <th rowSpan={2} className="border border-slate-800 px-1.5 py-1">
                    Technical
                  </th>
                </>
              )}
              <th
                colSpan={displayYears.length}
                className="border border-slate-800 px-2 py-1 text-center"
              >
                Batch
              </th>
              {editMode && (
                <th
                  rowSpan={2}
                  className="border border-slate-800 px-1.5 py-1 w-16 no-print"
                >
                  Actions
                </th>
              )}
            </tr>
            <tr className="bg-slate-50 font-bold text-center">
              {displayYears.map((yr) => (
                <th
                  key={yr}
                  className="border border-slate-800 px-2 py-1 min-w-[64px]"
                >
                  {yr}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filteredCompanies.length === 0 ? (
              <tr>
                <td
                  colSpan={
                    2 +
                    displayYears.length +
                    (showMetaCols ? 4 : 0) +
                    (editMode ? 1 : 0)
                  }
                  className="border border-slate-800 px-4 py-6 text-center text-slate-500"
                >
                  No company records found.
                </td>
              </tr>
            ) : (
              filteredCompanies.map((c, idx) => {
                const origIdx = companies.indexOf(c);
                const isEditing = editingIdx === origIdx && draftCo;
                return (
                  <tr
                    key={`${c.company_name}-${idx}`}
                    className="hover:bg-slate-50"
                  >
                    <td className="border border-slate-800 px-2 py-1 text-center">
                      {idx + 1}
                    </td>
                    <td className="border border-slate-800 px-2 py-1 text-left">
                      {isEditing ? (
                        <input
                          type="text"
                          value={draftCo.company_name}
                          onChange={(e) =>
                            setDraftCo({
                              ...draftCo,
                              company_name: e.target.value,
                            })
                          }
                          className="w-full border border-slate-400 px-1 py-0.5 text-[11px]"
                        />
                      ) : (
                        c.company_name
                      )}
                    </td>
                    {showMetaCols && (
                      <>
                        <td className="border border-slate-800 px-1.5 py-1 text-center">
                          {c.first_visit_year || "—"}
                        </td>
                        <td className="border border-slate-800 px-1.5 py-1 text-center">
                          {c.mnc_status || "—"}
                        </td>
                        <td className="border border-slate-800 px-1.5 py-1 text-center">
                          {c.criteria_yes_no || "—"}
                        </td>
                        <td className="border border-slate-800 px-1.5 py-1 text-center">
                          {c.technical_yes_no || "—"}
                        </td>
                      </>
                    )}
                    {displayYears.map((yr) => {
                      const val = (c.batch_data || {})[yr] ?? "—";
                      return (
                        <td
                          key={`${c.company_name}-${yr}`}
                          className="border border-slate-800 px-2 py-1 text-center"
                        >
                          {isEditing ? (
                            <input
                              type="text"
                              value={(draftCo.batch_data || {})[yr] ?? "—"}
                              onChange={(e) =>
                                setDraftCo({
                                  ...draftCo,
                                  batch_data: {
                                    ...draftCo.batch_data,
                                    [yr]: e.target.value,
                                  },
                                })
                              }
                              className="w-16 border border-slate-400 px-1 py-0.5 text-center text-[11px]"
                            />
                          ) : (
                            val
                          )}
                        </td>
                      );
                    })}
                    {editMode && (
                      <td className="border border-slate-800 px-1.5 py-1 text-center no-print whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                handleSaveEdit(c.company_name, origIdx)
                              }
                              className="p-0.5 text-emerald-700 hover:text-emerald-900"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingIdx(null);
                                setDraftCo(null);
                              }}
                              className="p-0.5 text-slate-600 hover:text-slate-900"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingIdx(origIdx);
                                setDraftCo({
                                  ...c,
                                  batch_data: { ...(c.batch_data || {}) },
                                });
                              }}
                              className="p-0.5 text-slate-700 hover:text-slate-900"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(origIdx)}
                              className="p-0.5 text-red-700 hover:text-red-900"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })
            )}

            {/* Official Summary Totals Footer matching Print-2025 rows 875..880 */}
            {extra.company_list_summary?.map((row) => (
              <tr key={row.label} className="bg-slate-100 font-bold">
                <td className="border border-slate-800 px-2 py-1" />
                <td className="border border-slate-800 px-2 py-1 text-left">
                  {row.label}
                </td>
                {showMetaCols && (
                  <td
                    colSpan={4}
                    className="border border-slate-800 px-2 py-1"
                  />
                )}
                {displayYears.map((yr) => (
                  <td
                    key={`${row.label}-${yr}`}
                    className="border border-slate-800 px-2 py-1 text-center"
                  >
                    {row.values[yr] ?? ""}
                  </td>
                ))}
                {editMode && (
                  <td className="border border-slate-800 px-1.5 py-1 no-print" />
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Institutional Signatories & Completion Footer */}
      {report && (
        <TcetFormFooter
          signatories={report.signatories}
          dueDate={sheetMeta?.due_date || report.due_date || ""}
          completionDate={
            sheetMeta?.completion_date || report.completion_date || ""
          }
          reasonIfLate={report.reason_if_late}
          showPrincipal={true}
          showVicePrincipal={true}
          showPlacementCoordinator={true}
        />
      )}
    </div>
  );
};
