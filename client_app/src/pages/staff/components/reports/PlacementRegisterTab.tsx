import React, { useMemo, useState } from "react";
import {
  Plus,
  Search,
  Edit2,
  Trash2,
  X,
  UserCheck,
  AlertCircle,
} from "lucide-react";
import toast from "react-hot-toast";
import {
  PlacementReport,
  PlacementRegisterEntry,
  calculateStats,
  normalizeEntriesWithDualOffers,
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

const createEmptyEntry = (
  defaultBranch: string
): Omit<PlacementRegisterEntry, "sr_no"> => ({
  branch: defaultBranch || "MCA",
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

function inferCategory(salaryLpa: number | null): "CAT-1" | "CAT-2" | "CAT-3" {
  if (salaryLpa != null && salaryLpa >= 10) return "CAT-1";
  if (salaryLpa != null && salaryLpa >= 5) return "CAT-2";
  return "CAT-3";
}

export const PlacementRegisterTab: React.FC<Props> = ({
  report,
  entries,
  companyNames,
  onUpdateEntries,
  onEntriesChangedAndSync,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [campusFilter, setCampusFilter] = useState<string>("ALL");
  const [dualOnly, setDualOnly] = useState(false);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [formData, setFormData] = useState<Omit<PlacementRegisterEntry, "sr_no">>(
    () => createEmptyEntry(report.program)
  );
  const [savingEntry, setSavingEntry] = useState(false);

  const filtered = useMemo(() => {
    return entries.filter((e) => {
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const hay = `${e.student_name} ${e.tnp_uid} ${e.employer_name} ${e.branch}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (categoryFilter !== "ALL" && e.employer_category !== categoryFilter) {
        return false;
      }
      if (campusFilter !== "ALL" && e.campus_on_off !== campusFilter) {
        return false;
      }
      if (dualOnly && !e.dual_offer) {
        return false;
      }
      return true;
    });
  }, [entries, searchQuery, categoryFilter, campusFilter, dualOnly]);

  const { uniqueStudents, dualStudents } = useMemo(
    () => normalizeEntriesWithDualOffers(entries),
    [entries]
  );

  const salaryStats = useMemo(() => {
    const vals = entries
      .map((e) => e.salary_lpa)
      .filter((v): v is number => v !== null && v > 0);
    return calculateStats(vals);
  }, [entries]);

  const stipendStats = useMemo(() => {
    const vals = entries
      .map((e) => Number(String(e.stipend_offered || "").replace(/[^\d.]/g, "")))
      .filter((v) => Number.isFinite(v) && v > 0);
    return calculateStats(vals);
  }, [entries]);

  const uidAlreadyExists = useMemo(() => {
    const uid = formData.tnp_uid.trim().toUpperCase();
    if (!uid) return false;
    return entries.some(
      (e, i) => i !== editingIndex && e.tnp_uid.trim().toUpperCase() === uid
    );
  }, [entries, formData.tnp_uid, editingIndex]);

  const openAddModal = () => {
    setEditingIndex(null);
    setFormData(createEmptyEntry(report.program));
    setIsModalOpen(true);
  };

  const openEditModal = (entry: PlacementRegisterEntry) => {
    const idx = entries.indexOf(entry);
    setEditingIndex(idx);
    const { sr_no: _omit, ...rest } = entry;
    setFormData({ ...rest });
    setIsModalOpen(true);
  };

  const commitUpdatedEntries = async (nextRaw: PlacementRegisterEntry[]) => {
    const { entries: normalized } = normalizeEntriesWithDualOffers(nextRaw);
    onUpdateEntries(normalized);
    if (onEntriesChangedAndSync) {
      setSavingEntry(true);
      try {
        await onEntriesChangedAndSync(normalized);
      } finally {
        setSavingEntry(false);
      }
    }
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.student_name.trim() || !formData.employer_name.trim()) {
      toast.error("Student Name and Employer Name are required.");
      return;
    }

    const newRow: PlacementRegisterEntry = {
      ...formData,
      sr_no: editingIndex !== null && editingIndex >= 0 ? editingIndex + 1 : entries.length + 1,
      branch: formData.branch.trim() || report.program,
      tnp_uid: formData.tnp_uid.trim(),
      student_name: formData.student_name.trim(),
      employer_name: formData.employer_name.trim(),
      dual_offer: Boolean(formData.dual_offer || uidAlreadyExists),
    };

    const next = [...entries];
    if (editingIndex !== null && editingIndex >= 0) {
      next[editingIndex] = { ...next[editingIndex], ...newRow };
    } else {
      next.push(newRow);
    }

    await commitUpdatedEntries(next);
    setIsModalOpen(false);
    toast.success(
      editingIndex !== null
        ? "Entry updated & statistics recalculated."
        : "Single entry added & report metrics recalculated."
    );
  };

  const handleDeleteEntry = async (entry: PlacementRegisterEntry) => {
    const next = entries.filter((item) => item !== entry);
    await commitUpdatedEntries(next);
    toast.success(`Removed entry for ${entry.student_name}.`);
  };

  const fmt = (n: number | null) =>
    n != null ? n.toFixed(2) : "—";

  return (
    <div className="space-y-4">
      <div className="official-doc-card rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        {/* Official Register Header */}
        <div className="border border-slate-300 rounded-md overflow-hidden">
          <div className="bg-slate-50 px-4 py-2 text-center border-b border-slate-300">
            <h2 className="text-base font-extrabold tracking-wider text-slate-900">
              THAKUR COLLEGE OF ENGINEERING &amp; TECHNOLOGY — T&amp;P CELL
            </h2>
            <p className="text-xs font-bold text-[#153f74] mt-0.5">
              Student Placement Register — {report.program} ({report.batch} Batch)
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-1.5 text-[11px] font-semibold text-slate-700 bg-white">
            <span>Doc Code: TCET/TNP/FRM/IP-06/02</span>
            <span>Revision: {report.revision || "B"}</span>
            <span>
              Total Offer Entries: <strong className="text-[#153f74]">{entries.length}</strong> &bull; Unique Placed:{" "}
              <strong className="text-emerald-700">{uniqueStudents}</strong> &bull; Dual Offer Students:{" "}
              <strong className="text-[#0059b3]">{dualStudents}</strong>
            </span>
          </div>
        </div>

        {/* Filter Bar + Manual Single Data Add Button */}
        <div className="flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="relative min-w-[220px] max-w-xs flex-1">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search student, UID, branch or company..."
                className="w-full rounded-md border border-slate-300 pl-8 pr-3 py-1.5 text-xs focus:border-[#0059b3] focus:outline-none"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
            >
              <option value="ALL">All Categories</option>
              <option value="CAT-1">CAT-1 (Super Dream)</option>
              <option value="CAT-2">CAT-2 (Dream)</option>
              <option value="CAT-3">CAT-3 (Normal)</option>
            </select>

            <select
              value={campusFilter}
              onChange={(e) => setCampusFilter(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
            >
              <option value="ALL">All Campus Modes</option>
              <option value="ON">ON Campus</option>
              <option value="OFF">OFF Campus</option>
            </select>

            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={dualOnly}
                onChange={(e) => setDualOnly(e.target.checked)}
                className="rounded border-slate-300 text-[#0059b3]"
              />
              Dual Offers Only
            </label>
          </div>

          <button
            type="button"
            disabled={savingEntry}
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0059b3] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#153f74] shadow-sm disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" /> Add Single Student Entry
          </button>
        </div>

        {/* All 15 Official Excel Register Columns */}
        <div className="overflow-x-auto rounded-md border border-slate-300">
          <table className="w-full text-[11px] official-excel-table">
            <thead>
              <tr className="bg-[#e8f0fe] text-slate-900">
                <th className="text-center w-10">Sr.</th>
                <th className="text-left">Branch / Div</th>
                <th className="text-left">UID</th>
                <th className="text-left min-w-[150px]">Name of Student</th>
                <th className="text-center">Employer Visit Date</th>
                <th className="text-center">Category</th>
                <th className="text-center">Type</th>
                <th className="text-left min-w-[150px]">Name of Employer</th>
                <th className="text-right">Stipend (PLI)</th>
                <th className="text-right">Salary (LPA)</th>
                <th className="text-center">Offers</th>
                <th className="text-left min-w-[110px]">Remark</th>
                <th className="text-center">Dual Offer</th>
                <th className="text-center">ON / OFF</th>
                <th className="text-center">Date of Joining</th>
                <th className="text-center w-16 no-print">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={16} className="py-10 text-center text-slate-500">
                    <UserCheck className="mx-auto mb-1.5 h-6 w-6 text-slate-300" />
                    No placement register entries recorded for {report.program} ({report.batch}).
                    Click <strong>Add Single Student Entry</strong> or upload the Master Database.
                  </td>
                </tr>
              ) : (
                filtered.map((e, idx) => (
                  <tr
                    key={e.id ?? `${e.tnp_uid}-${e.employer_name}-${idx}`}
                    className={`hover:bg-blue-50/40 ${
                      e.dual_offer ? "bg-amber-50/35" : ""
                    }`}
                  >
                    <td className="text-center font-medium text-slate-600">
                      {e.sr_no || idx + 1}
                    </td>
                    <td className="font-semibold text-slate-800 whitespace-nowrap">
                      {e.branch}
                      {e.division && !e.branch.includes("-") ? `-${e.division}` : ""}
                    </td>
                    <td className="font-mono text-[10px] text-slate-700 whitespace-nowrap">
                      {e.tnp_uid || "—"}
                    </td>
                    <td className="font-semibold text-slate-900">{e.student_name}</td>
                    <td className="text-center whitespace-nowrap text-slate-600">
                      {e.employer_visit_date || "—"}
                    </td>
                    <td className="text-center">
                      <span
                        className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          e.employer_category === "CAT-1"
                            ? "bg-indigo-100 text-indigo-800"
                            : e.employer_category === "CAT-2"
                            ? "bg-blue-100 text-[#153f74]"
                            : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {e.employer_category}
                      </span>
                    </td>
                    <td className="text-center whitespace-nowrap">{e.placement_type}</td>
                    <td className="font-medium text-slate-900">{e.employer_name}</td>
                    <td className="text-right font-mono">
                      {e.stipend_offered || "—"}
                    </td>
                    <td className="text-right font-bold text-[#153f74]">
                      {e.salary_lpa != null ? Number(e.salary_lpa).toFixed(2) : "—"}
                    </td>
                    <td className="text-center">{e.num_offers ?? 1}</td>
                    <td className="text-slate-600">{e.remark || "—"}</td>
                    <td className="text-center">
                      {e.dual_offer ? (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                          DUAL
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="text-center font-semibold">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] ${
                          e.campus_on_off === "OFF"
                            ? "bg-purple-100 text-purple-800"
                            : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {e.campus_on_off}
                      </span>
                    </td>
                    <td className="text-center whitespace-nowrap text-slate-600">
                      {e.date_of_joining || "—"}
                    </td>
                    <td className="text-center no-print">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(e)}
                          className="rounded bg-transparent p-1 text-slate-500 hover:bg-blue-50 hover:text-[#0059b3]"
                          title="Edit entry"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteEntry(e)}
                          className="rounded bg-transparent p-1 text-slate-500 hover:bg-red-50 hover:text-red-600"
                          title="Delete entry"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Excel Dual Offer Note */}
        <div className="rounded border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-xs font-semibold text-amber-900">
          Note: {dualStudents} Student{dualStudents === 1 ? " is" : "s are"} placed with Dual Offer &bull; {uniqueStudents} Unique Placed Student{uniqueStudents === 1 ? "" : "s"} across {entries.length} total offer record{entries.length === 1 ? "" : "s"}.
        </div>

        {/* Excel Side-by-Side Stipend & Salary Summary Stats */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 print-avoid-break">
          <div className="overflow-hidden rounded-md border border-slate-300">
            <div className="bg-[#e8f0fe] px-3 py-1.5 text-xs font-bold text-[#153f74] border-b border-slate-300">
              Stipend Offered During PLI (INR / Month)
            </div>
            <table className="w-full text-xs official-excel-table">
              <tbody>
                <tr>
                  <td className="font-semibold text-slate-700">Maximum</td>
                  <td className="text-right font-bold">{fmt(stipendStats.max)}</td>
                </tr>
                <tr>
                  <td className="font-semibold text-slate-700">Minimum</td>
                  <td className="text-right font-bold">{fmt(stipendStats.min)}</td>
                </tr>
                <tr>
                  <td className="font-semibold text-slate-700">Average</td>
                  <td className="text-right font-bold">{fmt(stipendStats.avg)}</td>
                </tr>
                <tr>
                  <td className="font-semibold text-slate-700">Median</td>
                  <td className="text-right font-bold">{fmt(stipendStats.median)}</td>
                </tr>
                <tr>
                  <td className="font-semibold text-slate-700">Mode</td>
                  <td className="text-right font-bold">{fmt(stipendStats.mode)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="overflow-hidden rounded-md border border-slate-300">
            <div className="bg-[#e8f0fe] px-3 py-1.5 text-xs font-bold text-[#153f74] border-b border-slate-300">
              Salary Offered for Placement (INR - LPA)
            </div>
            <table className="w-full text-xs official-excel-table">
              <tbody>
                <tr>
                  <td className="font-semibold text-slate-700">Maximum</td>
                  <td className="text-right font-bold text-[#153f74]">{fmt(salaryStats.max)}</td>
                </tr>
                <tr>
                  <td className="font-semibold text-slate-700">Minimum</td>
                  <td className="text-right font-bold">{fmt(salaryStats.min)}</td>
                </tr>
                <tr>
                  <td className="font-semibold text-slate-700">Average</td>
                  <td className="text-right font-bold text-[#0059b3]">{fmt(salaryStats.avg)}</td>
                </tr>
                <tr>
                  <td className="font-semibold text-slate-700">Median</td>
                  <td className="text-right font-bold">{fmt(salaryStats.median)}</td>
                </tr>
                <tr>
                  <td className="font-semibold text-slate-700">Mode</td>
                  <td className="text-right font-bold">{fmt(salaryStats.mode)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Excel Register Signatories Footer */}
        <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 text-xs sm:grid-cols-3 text-center print-avoid-break">
          <div className="rounded border border-slate-200 bg-slate-50/70 p-3">
            <div className="font-bold text-slate-900">
              {report.signatories?.clerk?.name || "(Rajesh Singh)"}
            </div>
            <div className="text-slate-600">
              {report.signatories?.clerk?.designation || "Sr.Clerk"}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Date: {report.signatories?.clerk?.date || report.report_date || "—"}
            </div>
          </div>
          <div className="rounded border border-slate-200 bg-slate-50/70 p-3">
            <div className="font-bold text-slate-900">
              {report.signatories?.placement_officer?.name || "(Ms. Rupali Mane)"}
            </div>
            <div className="text-slate-600">
              {report.signatories?.placement_officer?.designation || "Dy.(Placement Officer)"}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Date: {report.signatories?.placement_officer?.date || report.report_date || "—"}
            </div>
          </div>
          <div className="rounded border border-slate-200 bg-slate-50/70 p-3">
            <div className="font-bold text-slate-900">
              {report.signatories?.dean?.name || "(Dr. Zahir Aalam)"}
            </div>
            <div className="text-slate-600">
              {report.signatories?.dean?.designation || "Dean(TP&IL)"}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Date: {report.signatories?.dean?.date || report.report_date || "—"}
            </div>
          </div>
        </div>
      </div>

      {/* Add / Edit Single Student Entry Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/50 p-4 no-print">
          <div className="w-full max-w-2xl overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between bg-[#153f74] px-4 py-3 text-white">
              <h3 className="text-sm font-bold">
                {editingIndex !== null
                  ? "Edit Student Placement Entry"
                  : `Add Single Entry — ${report.program} (${report.batch} Batch)`}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="rounded bg-transparent p-1 text-white hover:bg-white/15"
                aria-label="Close entry modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEntry} className="max-h-[78vh] overflow-y-auto p-4 space-y-3 text-xs">
              {uidAlreadyExists && (
                <div className="flex items-center gap-2 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                  <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    UID <strong>{formData.tnp_uid}</strong> already appears in this register. Saving will automatically mark this offer as a <strong>Dual Offer</strong>.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Branch / Div *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.branch}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, branch: e.target.value }))
                    }
                    placeholder={`e.g. ${report.program}-A`}
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    T&amp;P UID
                  </label>
                  <input
                    type="text"
                    value={formData.tnp_uid}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, tnp_uid: e.target.value }))
                    }
                    placeholder="e.g. 25-COMP01-27"
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Student Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.student_name}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, student_name: e.target.value }))
                    }
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Name of Employer *
                  </label>
                  <input
                    type="text"
                    required
                    list="register-company-suggestions"
                    value={formData.employer_name}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, employer_name: e.target.value }))
                    }
                    placeholder="Select or type company name"
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                  />
                  <datalist id="register-company-suggestions">
                    {companyNames.map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Employer Visit Date
                  </label>
                  <input
                    type="text"
                    value={formData.employer_visit_date}
                    onChange={(e) =>
                      setFormData((p) => ({
                        ...p,
                        employer_visit_date: e.target.value,
                      }))
                    }
                    placeholder="DD/MM/YYYY"
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Salary (LPA)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={formData.salary_lpa ?? ""}
                    onChange={(e) => {
                      const val =
                        e.target.value === "" ? null : Number(e.target.value);
                      setFormData((p) => ({
                        ...p,
                        salary_lpa: val,
                        employer_category:
                          editingIndex === null ? inferCategory(val) : p.employer_category,
                      }));
                    }}
                    placeholder="e.g. 7.50"
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Stipend (PLI)
                  </label>
                  <input
                    type="text"
                    value={formData.stipend_offered}
                    onChange={(e) =>
                      setFormData((p) => ({
                        ...p,
                        stipend_offered: e.target.value,
                      }))
                    }
                    placeholder="e.g. 25000"
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Category
                  </label>
                  <select
                    value={formData.employer_category}
                    onChange={(e) =>
                      setFormData((p) => ({
                        ...p,
                        employer_category: e.target.value as any,
                      }))
                    }
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    <option value="CAT-1">CAT-1 (&ge;10 LPA)</option>
                    <option value="CAT-2">CAT-2 (5–9.99 LPA)</option>
                    <option value="CAT-3">CAT-3 (&lt;5 LPA)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Placement Type
                  </label>
                  <select
                    value={formData.placement_type}
                    onChange={(e) =>
                      setFormData((p) => ({
                        ...p,
                        placement_type: e.target.value as any,
                        campus_on_off:
                          e.target.value === "Off-Campus" ? "OFF" : p.campus_on_off,
                      }))
                    }
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    <option value="Regular">Regular</option>
                    <option value="HackwithInfy">HackwithInfy</option>
                    <option value="AEDP">AEDP</option>
                    <option value="PLI">PLI</option>
                    <option value="OJT">OJT</option>
                    <option value="Off-Campus">Off-Campus</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Campus Mode
                  </label>
                  <select
                    value={formData.campus_on_off}
                    onChange={(e) =>
                      setFormData((p) => ({
                        ...p,
                        campus_on_off: e.target.value === "OFF" ? "OFF" : "ON",
                      }))
                    }
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    <option value="ON">ON Campus</option>
                    <option value="OFF">OFF Campus</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Date of Joining
                  </label>
                  <input
                    type="date"
                    value={formData.date_of_joining || ""}
                    onChange={(e) =>
                      setFormData((p) => ({
                        ...p,
                        date_of_joining: e.target.value || null,
                      }))
                    }
                    className="w-full rounded border border-slate-300 px-2 py-1.5"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Remark
                  </label>
                  <input
                    type="text"
                    value={formData.remark}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, remark: e.target.value }))
                    }
                    placeholder="e.g. Dual offer / PPO / Selected"
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                <label className="inline-flex items-center gap-2 font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={Boolean(formData.dual_offer || uidAlreadyExists)}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, dual_offer: e.target.checked }))
                    }
                    className="rounded border-slate-300 text-[#0059b3]"
                  />
                  Mark as Dual Offer
                </label>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="rounded border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEntry}
                    className="rounded bg-[#0059b3] px-4 py-1.5 font-semibold text-white hover:bg-[#153f74] disabled:opacity-50"
                  >
                    {editingIndex !== null ? "Save Changes" : "Add Entry & Recalculate"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
