import React, { useMemo, useState } from "react";
import { Plus, Trash2, Edit3, Check, X, Search } from "lucide-react";
import toast from "react-hot-toast";
import { TcetFormFooter, TcetFormHeader } from "./TcetReportChrome";
import {
  calculateStats,
  getReportExtraMeta,
  PlacementRegisterEntry,
  PlacementReport,
} from "./types";

interface Props {
  report: PlacementReport;
  entries: PlacementRegisterEntry[];
  companyNames: string[];
  onUpdateEntries: (entries: PlacementRegisterEntry[]) => void;
  onSaveReport?: (report: PlacementReport) => void;
  onEntriesChangedAndSync?: (
    entries: PlacementRegisterEntry[]
  ) => Promise<void> | void;
}

const formatCatDisplay = (cat?: string) => {
  const up = (cat || "CAT-3").toUpperCase();
  if (up.includes("1")) return "Cat-1";
  if (up.includes("2")) return "Cat-2";
  return "Cat-3";
};

const formatSalaryCell = (e: PlacementRegisterEntry) => {
  if (e.salary_lpa !== null && e.salary_lpa !== undefined && !Number.isNaN(Number(e.salary_lpa))) {
    const n = Number(e.salary_lpa);
    return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, "");
  }
  const rem = (e.remark || "").trim();
  if (
    rem.toLowerCase().includes("industry") ||
    rem.toLowerCase().includes("performance")
  ) {
    return rem;
  }
  return "";
};

const BLANK_NEW_ENTRY = (
  report: PlacementReport,
  nextSr: number
): PlacementRegisterEntry => ({
  sr_no: nextSr,
  branch: report.program === "ALL" ? "COMP-A" : report.program,
  division: "",
  tnp_uid: "",
  student_name: "",
  employer_visit_date: "",
  employer_category: "CAT-3",
  placement_type: "Regular",
  employer_name: "",
  stipend_offered: "",
  salary_lpa: null,
  num_offers: 1,
  remark: "",
  dual_offer: false,
  campus_on_off: "ON",
  date_of_joining: null,
});

export const PlacementRegisterTab: React.FC<Props> = ({
  report,
  entries,
  companyNames,
  onUpdateEntries,
  onEntriesChangedAndSync,
}) => {
  const extra = getReportExtraMeta(report);
  const sheetMeta = extra.sheet_refs?.register;

  const [searchTerm, setSearchTerm] = useState("");
  const [branchFilter, setBranchFilter] = useState("ALL");
  const [editMode, setEditMode] = useState(false);
  const [showExtendedCols, setShowExtendedCols] = useState(false);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [draftRow, setDraftRow] = useState<PlacementRegisterEntry | null>(null);
  const [addingRow, setAddingRow] = useState(false);
  const [newRow, setNewRow] = useState<PlacementRegisterEntry>(() =>
    BLANK_NEW_ENTRY(report, entries.length + 1)
  );

  const uniqueBranches = useMemo(() => {
    const set = new Set<string>();
    entries.forEach((e) => {
      if (e.branch) set.add(e.branch);
    });
    return Array.from(set).sort();
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return entries.filter((e) => {
      if (branchFilter !== "ALL" && e.branch !== branchFilter) return false;
      if (!q) return true;
      return (
        (e.student_name || "").toLowerCase().includes(q) ||
        (e.tnp_uid || "").toLowerCase().includes(q) ||
        (e.employer_name || "").toLowerCase().includes(q) ||
        (e.branch || "").toLowerCase().includes(q)
      );
    });
  }, [entries, searchTerm, branchFilter]);

  const computedSummary = useMemo(() => {
    const nonRejected = entries.filter(
      (e) =>
        e.placement_type !== "Offer Rejected" &&
        !(e.remark || "").toLowerCase().includes("reject")
    );
    const seen = new Set<string>();
    let dualCount = 0;
    const uidCounts = new Map<string, number>();
    nonRejected.forEach((e) => {
      const k = (e.tnp_uid || e.student_name || String(e.sr_no))
        .trim()
        .toUpperCase();
      uidCounts.set(k, (uidCounts.get(k) || 0) + 1);
      seen.add(k);
    });
    uidCounts.forEach((cnt) => {
      if (cnt > 1) dualCount += 1;
    });

    const salaries = nonRejected
      .map((e) => Number(e.salary_lpa))
      .filter((n) => Number.isFinite(n) && n > 0);
    const stipends = nonRejected
      .map((e) => {
        const m = String(e.stipend_offered || "")
          .replace(/,/g, "")
          .match(/\d+(?:\.\d+)?/);
        return m ? Number(m[0]) : NaN;
      })
      .filter((n) => Number.isFinite(n) && n > 0);

    const liveSalary = calculateStats(salaries);
    const liveStipend = calculateStats(stipends);
    const officialStats = report.statistics;
    const useOfficial =
      extra.seed_version === "2025_v1" && !extra.recalculated_from_edits;

    return {
      dualCount: useOfficial && officialStats
        ? officialStats.dual_offer_students
        : dualCount,
      stipend: useOfficial && officialStats?.stipend
        ? officialStats.stipend
        : liveStipend,
      salary: useOfficial && officialStats?.salary
        ? officialStats.salary
        : liveSalary,
    };
  }, [entries, report.statistics, extra]);

  const commitEntries = async (next: PlacementRegisterEntry[]) => {
    const normalized = next.map((e, i) => ({ ...e, sr_no: i + 1 }));
    onUpdateEntries(normalized);
    if (onEntriesChangedAndSync) {
      await onEntriesChangedAndSync(normalized);
    }
  };

  const handleSaveEdit = async (origSrNo: number) => {
    if (!draftRow) return;
    if (!draftRow.student_name.trim() || !draftRow.employer_name.trim()) {
      toast.error("Student Name and Employer Name are required.");
      return;
    }
    const next = entries.map((e) => (e.sr_no === origSrNo ? draftRow : e));
    setEditingIdx(null);
    setDraftRow(null);
    await commitEntries(next);
    toast.success("Register row updated.");
  };

  const handleDeleteRow = async (origSrNo: number) => {
    const next = entries.filter((e) => e.sr_no !== origSrNo);
    await commitEntries(next);
    toast.success("Register row removed.");
  };

  const handleCreateNewRow = async () => {
    if (!newRow.student_name.trim() || !newRow.employer_name.trim()) {
      toast.error("Student Name and Employer Name are required.");
      return;
    }
    const next = [...entries, newRow];
    setAddingRow(false);
    setNewRow(BLANK_NEW_ENTRY(report, next.length + 1));
    await commitEntries(next);
    toast.success("Added student placement entry.");
  };

  return (
    <div className="bg-white border border-slate-300 shadow-sm p-4 sm:p-6 print:border-0 print:shadow-none print:p-0">
      {/* Screen Toolbar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 no-print">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search UID, student, company..."
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md w-56 focus:outline-none focus:border-slate-600"
            />
          </div>

          {uniqueBranches.length > 1 && (
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-800"
            >
              <option value="ALL">All Divisions ({entries.length})</option>
              {uniqueBranches.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          )}

          <span className="text-xs text-slate-500 ml-1">
            Showing {filteredEntries.length} of {entries.length} entries
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowExtendedCols((v) => !v)}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md border ${
              showExtendedCols
                ? "border-slate-800 bg-slate-800 text-white"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {showExtendedCols ? "Official 11 Cols" : "Extended Cols"}
          </button>

          <button
            type="button"
            onClick={() => {
              setEditMode((v) => !v);
              setEditingIdx(null);
              setDraftRow(null);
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
            onClick={() => {
              setNewRow(BLANK_NEW_ENTRY(report, entries.length + 1));
              setAddingRow(true);
            }}
            className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-md border border-slate-800 bg-white text-slate-900 hover:bg-slate-100"
          >
            <Plus className="h-3.5 w-3.5" /> Add Row
          </button>
        </div>
      </div>

      {/* Add Row Inline Form */}
      {addingRow && (
        <div className="mb-4 p-3 border border-slate-300 bg-slate-50 rounded-md no-print">
          <div className="text-xs font-semibold text-slate-800 mb-2">
            Add Placement Register Entry
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2 text-xs">
            <input
              type="text"
              placeholder="Branch Div (e.g. COMP-A)"
              value={newRow.branch}
              onChange={(e) => setNewRow({ ...newRow, branch: e.target.value })}
              className="border border-slate-300 rounded px-2 py-1 bg-white"
            />
            <input
              type="text"
              placeholder="T&P UID"
              value={newRow.tnp_uid}
              onChange={(e) =>
                setNewRow({ ...newRow, tnp_uid: e.target.value })
              }
              className="border border-slate-300 rounded px-2 py-1 bg-white"
            />
            <input
              type="text"
              placeholder="Student Name *"
              value={newRow.student_name}
              onChange={(e) =>
                setNewRow({ ...newRow, student_name: e.target.value })
              }
              className="border border-slate-300 rounded px-2 py-1 bg-white sm:col-span-2"
            />
            <input
              type="text"
              placeholder="Visit/Result Date"
              value={newRow.employer_visit_date}
              onChange={(e) =>
                setNewRow({ ...newRow, employer_visit_date: e.target.value })
              }
              className="border border-slate-300 rounded px-2 py-1 bg-white"
            />
            <select
              value={newRow.employer_category}
              onChange={(e) =>
                setNewRow({
                  ...newRow,
                  employer_category: e.target.value as PlacementRegisterEntry["employer_category"],
                })
              }
              className="border border-slate-300 rounded px-2 py-1 bg-white"
            >
              <option value="CAT-1">Cat-1 (Super Dream)</option>
              <option value="CAT-2">Cat-2 (Dream)</option>
              <option value="CAT-3">Cat-3 (Normal)</option>
            </select>
            <select
              value={newRow.placement_type}
              onChange={(e) =>
                setNewRow({
                  ...newRow,
                  placement_type: e.target.value as PlacementRegisterEntry["placement_type"],
                })
              }
              className="border border-slate-300 rounded px-2 py-1 bg-white"
            >
              <option value="Regular">Regular</option>
              <option value="PLI">PLI</option>
              <option value="AEDP">AEDP</option>
              <option value="OJT">OJT</option>
              <option value="HackwithInfy">HackwithInfy</option>
              <option value="Off-Campus">Off-Campus</option>
              <option value="Offer Rejected">Offer Rejected</option>
            </select>
            <input
              type="text"
              list="tcet-reg-company-list"
              placeholder="Employer Name *"
              value={newRow.employer_name}
              onChange={(e) =>
                setNewRow({ ...newRow, employer_name: e.target.value })
              }
              className="border border-slate-300 rounded px-2 py-1 bg-white sm:col-span-2"
            />
            <input
              type="text"
              placeholder="Stipend"
              value={newRow.stipend_offered}
              onChange={(e) =>
                setNewRow({ ...newRow, stipend_offered: e.target.value })
              }
              className="border border-slate-300 rounded px-2 py-1 bg-white"
            />
            <input
              type="number"
              step="0.01"
              placeholder="Salary (LPA)"
              value={newRow.salary_lpa ?? ""}
              onChange={(e) =>
                setNewRow({
                  ...newRow,
                  salary_lpa: e.target.value ? Number(e.target.value) : null,
                })
              }
              className="border border-slate-300 rounded px-2 py-1 bg-white"
            />
            <input
              type="number"
              placeholder="No. of Offers"
              value={newRow.num_offers ?? ""}
              onChange={(e) =>
                setNewRow({
                  ...newRow,
                  num_offers: e.target.value ? Number(e.target.value) : null,
                })
              }
              className="border border-slate-300 rounded px-2 py-1 bg-white"
            />
            <select
              value={newRow.campus_on_off}
              onChange={(e) =>
                setNewRow({
                  ...newRow,
                  campus_on_off: e.target.value as "ON" | "OFF",
                })
              }
              className="border border-slate-300 rounded px-2 py-1 bg-white"
            >
              <option value="ON">ON Campus</option>
              <option value="OFF">OFF Campus</option>
            </select>
          </div>
          <datalist id="tcet-reg-company-list">
            {companyNames.map((cn) => (
              <option key={cn} value={cn} />
            ))}
          </datalist>
          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              onClick={handleCreateNewRow}
              className="px-3 py-1 text-xs font-semibold bg-slate-900 text-white rounded hover:bg-slate-800"
            >
              Save Entry
            </button>
            <button
              type="button"
              onClick={() => setAddingRow(false)}
              className="px-3 py-1 text-xs font-medium border border-slate-300 bg-white rounded hover:bg-slate-50"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Official Document Header (Image 1) */}
      <TcetFormHeader
        formCode={sheetMeta?.code || "TCET/T&P/FRM/IP-06/02"}
        refNo={sheetMeta?.ref || report.report_no || ""}
        title={
          sheetMeta?.title ||
          `Students Placement Register of ${report.batch} Batch${
            report.program !== "ALL" ? ` (${report.program})` : ""
          }`
        }
        revision={sheetMeta?.revision || report.revision || "B"}
        dateStr={sheetMeta?.date || report.report_date || ""}
        legend="Employer Category: Cat-1 represents Super Dream Companies, Cat-2 represents Dream Companies, and Cat-3 represents Normal Companies."
      />

      {/* Official 11-Column Register Table matching Image 1 */}
      <div className="overflow-x-auto print:overflow-visible">
        <table className="tcet-official-table w-full text-[11px] text-slate-900">
          <thead>
            <tr className="bg-slate-100 text-center font-bold text-slate-900">
              <th className="border border-slate-800 px-1.5 py-1.5 w-10">
                Sr. No.
              </th>
              <th className="border border-slate-800 px-2 py-1.5 w-20">
                Branch Div
              </th>
              <th className="border border-slate-800 px-2 py-1.5 w-28">
                T&amp;P (UID)
              </th>
              <th className="border border-slate-800 px-2 py-1.5 min-w-[180px]">
                Student Name
              </th>
              <th className="border border-slate-800 px-2 py-1.5 w-28">
                Employer Visit and Result Announcement Date
              </th>
              <th className="border border-slate-800 px-1.5 py-1.5 w-24">
                Employer Category Cat-1/Cat-2/Cat-3
              </th>
              <th className="border border-slate-800 px-1.5 py-1.5 w-20">
                Type of Placement
              </th>
              <th className="border border-slate-800 px-2 py-1.5 min-w-[160px]">
                Employer Name
              </th>
              <th className="border border-slate-800 px-1.5 py-1.5 w-16">
                Stipend Offered
              </th>
              <th className="border border-slate-800 px-1.5 py-1.5 w-20">
                Salary offered for Placement (INR-LPA.)
              </th>
              <th className="border border-slate-800 px-1.5 py-1.5 w-14">
                No. of Offers
              </th>
              {showExtendedCols && (
                <>
                  <th className="border border-slate-800 px-1.5 py-1.5 no-print">
                    Dual
                  </th>
                  <th className="border border-slate-800 px-1.5 py-1.5 no-print">
                    ON/OFF
                  </th>
                  <th className="border border-slate-800 px-2 py-1.5 no-print">
                    Remark
                  </th>
                </>
              )}
              {editMode && (
                <th className="border border-slate-800 px-1.5 py-1.5 w-16 no-print">
                  Actions
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {filteredEntries.length === 0 ? (
              <tr>
                <td
                  colSpan={11 + (showExtendedCols ? 3 : 0) + (editMode ? 1 : 0)}
                  className="border border-slate-800 px-4 py-6 text-center text-slate-500"
                >
                  No placement register records found for {report.batch}{" "}
                  {report.program}.
                </td>
              </tr>
            ) : (
              filteredEntries.map((entry, idx) => {
                const isEditing = editingIdx === entry.sr_no && draftRow;
                const branchLabel =
                  entry.division &&
                  !entry.branch.toUpperCase().endsWith(`-${entry.division.toUpperCase()}`)
                    ? `${entry.branch}-${entry.division}`
                    : entry.branch;

                return (
                  <tr
                    key={`${entry.sr_no}-${entry.tnp_uid}-${idx}`}
                    className="hover:bg-slate-50"
                  >
                    <td className="border border-slate-800 px-1.5 py-1 text-center">
                      {entry.sr_no}
                    </td>
                    <td className="border border-slate-800 px-1.5 py-1 text-center whitespace-nowrap">
                      {isEditing ? (
                        <input
                          type="text"
                          value={draftRow.branch}
                          onChange={(ev) =>
                            setDraftRow({ ...draftRow, branch: ev.target.value })
                          }
                          className="w-20 border border-slate-400 px-1 py-0.5 text-[11px]"
                        />
                      ) : (
                        branchLabel
                      )}
                    </td>
                    <td className="border border-slate-800 px-1.5 py-1 text-center whitespace-nowrap">
                      {isEditing ? (
                        <input
                          type="text"
                          value={draftRow.tnp_uid}
                          onChange={(ev) =>
                            setDraftRow({ ...draftRow, tnp_uid: ev.target.value })
                          }
                          className="w-24 border border-slate-400 px-1 py-0.5 text-[11px]"
                        />
                      ) : (
                        entry.tnp_uid
                      )}
                    </td>
                    <td className="border border-slate-800 px-2 py-1 text-left">
                      {isEditing ? (
                        <input
                          type="text"
                          value={draftRow.student_name}
                          onChange={(ev) =>
                            setDraftRow({
                              ...draftRow,
                              student_name: ev.target.value,
                            })
                          }
                          className="w-full border border-slate-400 px-1 py-0.5 text-[11px]"
                        />
                      ) : (
                        entry.student_name
                      )}
                    </td>
                    <td className="border border-slate-800 px-1.5 py-1 text-center">
                      {isEditing ? (
                        <input
                          type="text"
                          value={draftRow.employer_visit_date}
                          onChange={(ev) =>
                            setDraftRow({
                              ...draftRow,
                              employer_visit_date: ev.target.value,
                            })
                          }
                          className="w-24 border border-slate-400 px-1 py-0.5 text-[11px]"
                        />
                      ) : (
                        entry.employer_visit_date || ""
                      )}
                    </td>
                    <td className="border border-slate-800 px-1.5 py-1 text-center whitespace-nowrap">
                      {isEditing ? (
                        <select
                          value={draftRow.employer_category}
                          onChange={(ev) =>
                            setDraftRow({
                              ...draftRow,
                              employer_category: ev.target.value as PlacementRegisterEntry["employer_category"],
                            })
                          }
                          className="border border-slate-400 px-1 py-0.5 text-[11px]"
                        >
                          <option value="CAT-1">Cat-1</option>
                          <option value="CAT-2">Cat-2</option>
                          <option value="CAT-3">Cat-3</option>
                        </select>
                      ) : (
                        formatCatDisplay(entry.employer_category)
                      )}
                    </td>
                    <td className="border border-slate-800 px-1.5 py-1 text-center whitespace-nowrap">
                      {isEditing ? (
                        <select
                          value={draftRow.placement_type}
                          onChange={(ev) =>
                            setDraftRow({
                              ...draftRow,
                              placement_type: ev.target.value as PlacementRegisterEntry["placement_type"],
                            })
                          }
                          className="border border-slate-400 px-1 py-0.5 text-[11px]"
                        >
                          <option value="Regular">Regular</option>
                          <option value="PLI">PLI</option>
                          <option value="AEDP">AEDP</option>
                          <option value="OJT">OJT</option>
                          <option value="HackwithInfy">HackwithInfy</option>
                          <option value="Off-Campus">Off-Campus</option>
                          <option value="Offer Rejected">Offer Rejected</option>
                        </select>
                      ) : (
                        entry.placement_type
                      )}
                    </td>
                    <td className="border border-slate-800 px-2 py-1 text-left">
                      {isEditing ? (
                        <input
                          type="text"
                          value={draftRow.employer_name}
                          onChange={(ev) =>
                            setDraftRow({
                              ...draftRow,
                              employer_name: ev.target.value,
                            })
                          }
                          className="w-full border border-slate-400 px-1 py-0.5 text-[11px]"
                        />
                      ) : (
                        entry.employer_name
                      )}
                    </td>
                    <td className="border border-slate-800 px-1.5 py-1 text-center">
                      {isEditing ? (
                        <input
                          type="text"
                          value={draftRow.stipend_offered}
                          onChange={(ev) =>
                            setDraftRow({
                              ...draftRow,
                              stipend_offered: ev.target.value,
                            })
                          }
                          className="w-16 border border-slate-400 px-1 py-0.5 text-[11px]"
                        />
                      ) : (
                        entry.stipend_offered || ""
                      )}
                    </td>
                    <td className="border border-slate-800 px-1.5 py-1 text-center">
                      {isEditing ? (
                        <input
                          type="number"
                          step="0.01"
                          value={draftRow.salary_lpa ?? ""}
                          onChange={(ev) =>
                            setDraftRow({
                              ...draftRow,
                              salary_lpa: ev.target.value
                                ? Number(ev.target.value)
                                : null,
                            })
                          }
                          className="w-16 border border-slate-400 px-1 py-0.5 text-[11px]"
                        />
                      ) : (
                        formatSalaryCell(entry)
                      )}
                    </td>
                    <td className="border border-slate-800 px-1.5 py-1 text-center">
                      {isEditing ? (
                        <input
                          type="number"
                          value={draftRow.num_offers ?? ""}
                          onChange={(ev) =>
                            setDraftRow({
                              ...draftRow,
                              num_offers: ev.target.value
                                ? Number(ev.target.value)
                                : null,
                            })
                          }
                          className="w-12 border border-slate-400 px-1 py-0.5 text-[11px]"
                        />
                      ) : entry.num_offers != null && entry.num_offers > 0 ? (
                        entry.num_offers
                      ) : (
                        ""
                      )}
                    </td>

                    {showExtendedCols && (
                      <>
                        <td className="border border-slate-800 px-1.5 py-1 text-center no-print">
                          {entry.dual_offer ? "1" : "—"}
                        </td>
                        <td className="border border-slate-800 px-1.5 py-1 text-center no-print">
                          {entry.campus_on_off}
                        </td>
                        <td className="border border-slate-800 px-1.5 py-1 text-left no-print">
                          {entry.remark || "—"}
                        </td>
                      </>
                    )}

                    {editMode && (
                      <td className="border border-slate-800 px-1.5 py-1 text-center no-print whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleSaveEdit(entry.sr_no)}
                              className="p-0.5 text-emerald-700 hover:text-emerald-900"
                              title="Save"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingIdx(null);
                                setDraftRow(null);
                              }}
                              className="p-0.5 text-slate-600 hover:text-slate-900"
                              title="Cancel"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingIdx(entry.sr_no);
                                setDraftRow({ ...entry });
                              }}
                              className="p-0.5 text-slate-700 hover:text-slate-900"
                              title="Edit Row"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteRow(entry.sr_no)}
                              className="p-0.5 text-red-700 hover:text-red-900"
                              title="Delete Row"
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
          </tbody>
        </table>
      </div>

      {/* Dual Offer Note & Salary/Stipend Statistical Summary */}
      <div className="mt-4 space-y-3 print-break-avoid">
        <div className="text-xs font-bold text-slate-900">
          {computedSummary.dualCount} students are placed in two companies
        </div>

        <div className="max-w-md overflow-x-auto">
          <table className="tcet-official-table w-full text-[11px]">
            <thead>
              <tr className="bg-slate-100 font-bold text-center">
                <th className="border border-slate-800 px-2 py-1 text-left">
                  Metric
                </th>
                <th className="border border-slate-800 px-2 py-1">
                  Stipend offered during PLI
                </th>
                <th className="border border-slate-800 px-2 py-1">
                  Salary offered for Placement (INR-LPA.)
                </th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ["Maximum", "max"],
                  ["Minimum", "min"],
                  ["Average", "avg"],
                  ["Median", "median"],
                  ["Mode", "mode"],
                ] as const
              ).map(([label, key]) => {
                const stVal = computedSummary.stipend[key];
                const salVal = computedSummary.salary[key];
                return (
                  <tr key={key}>
                    <td className="border border-slate-800 px-2 py-1 font-semibold">
                      {label}
                    </td>
                    <td className="border border-slate-800 px-2 py-1 text-center">
                      {stVal != null ? Number(stVal).toLocaleString("en-IN", { maximumFractionDigits: 2 }) : "—"}
                    </td>
                    <td className="border border-slate-800 px-2 py-1 text-center">
                      {salVal != null ? Number(salVal).toFixed(2) : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Institutional Signatories & Completion Footer */}
      <TcetFormFooter
        signatories={report.signatories}
        dueDate={sheetMeta?.due_date || report.due_date || ""}
        completionDate={
          sheetMeta?.completion_date || report.completion_date || ""
        }
        reasonIfLate={report.reason_if_late}
        showVicePrincipal={false}
        compact={true}
      />
    </div>
  );
};
