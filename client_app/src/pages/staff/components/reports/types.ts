export interface Signatory {
  name: string;
  designation: string;
  date?: string;
}

export interface SignatoriesMap {
  clerk?: Signatory;
  placement_officer?: Signatory;
  dean?: Signatory;
  vice_principal?: Signatory;
  [key: string]: Signatory | undefined;
}

export interface PlacementRegisterEntry {
  id?: number;
  report?: number;
  sr_no: number;
  branch: string;
  division?: string;
  tnp_uid: string;
  student_name: string;
  employer_visit_date: string;
  employer_category: "CAT-1" | "CAT-2" | "CAT-3";
  placement_type:
    | "Regular"
    | "HackwithInfy"
    | "AEDP"
    | "PLI"
    | "OJT"
    | "Off-Campus"
    | "Offer Rejected";
  employer_name: string;
  stipend_offered: string;
  salary_lpa: number | null;
  num_offers: number | null;
  remark: string;
  dual_offer: boolean;
  campus_on_off: "ON" | "OFF";
  date_of_joining?: string | null;
}

export interface CompanyRecord {
  id?: number;
  report?: number | null;
  company_name: string;
  first_visit_year: string;
  mnc_status: string;
  criteria_yes_no: string;
  technical_yes_no: string;
  batch_data: Record<string, string>;
  notes?: string;
  is_current_batch: boolean;
}

export interface MonthData {
  companies: number;
  placed: number;
}

export interface PhaseWiseReport {
  id?: number;
  report?: number;
  phase: "I" | "II" | "III";
  total_admitted: number;
  opt_out: number;
  opted_higher_studies: number;
  interested: number;
  eligible: number;
  companies_visited: number;
  students_placed: number;
  monthly_data: Record<string, MonthData>;
  off_campus_placed: number;
  due_date?: string | null;
  completion_date?: string | null;
  reason_if_late?: string;
  sub_total?: number;
  placement_percentage?: number;
}

export interface StatsSummaryBucket {
  max: number | null;
  min: number | null;
  avg: number | null;
  median: number | null;
  mode: number | null;
}

export interface ReportStatistics {
  students_placed: number;
  total_offers: number;
  single_offers_on_campus?: number;
  dual_offer_students?: number;
  on_campus: number;
  off_campus: number;
  off_campus_unique?: number;
  cumulative_total: number;
  cumulative_eligible?: number;
  cumulative_not_eligible?: number;
  cumulative_pct_interested: number;
  cumulative_pct_eligible: number;
  cumulative_pct_not_eligible: number;
  super_dream_dream_count: number;
  super_dream_pct?: number;
  companies_visited: number;
  salary: StatsSummaryBucket;
  stipend: StatsSummaryBucket;
  placement_pct_of_interested: number;
  placement_pct_of_eligible: number;
  placement_pct_of_not_eligible: number;
  avg_placement_index: number;
  opt_out_pct_of_admitted?: number;
  interested_pct_of_admitted?: number;
  eligible_pct_of_interested?: number;
  not_eligible_pct_of_interested?: number;
}

export interface Phase1Process {
  sr_no: number;
  notice_month: string;
  date_of_process: string;
  name_of_employer: string;
  employer_category: string;
  type_of_placement: string;
  salary_lpa: number | string;
  selected: number;
  appeared: number;
  pct_age?: string;
  offers_cum?: number;
  students_cum?: number;
  is_first?: boolean;
}

export interface PlacementReport {
  id?: number;
  batch: string;
  program: string;
  ref_no: string;
  report_no: string;
  revision: string;
  report_date: string | null;
  admitted_final_year: number;
  opt_out: number;
  interested: number;
  eligible: number;
  not_eligible: number;
  due_date?: string | null;
  completion_date?: string | null;
  reason_if_late?: string;
  signatories: SignatoriesMap;
  copy_to: string[];
  phase1_processes?: Phase1Process[];
  extra_metadata?: Record<string, any>;
  is_draft: boolean;
  register_entries?: PlacementRegisterEntry[];
  phase_reports?: PhaseWiseReport[];
  company_records?: CompanyRecord[];
  statistics?: ReportStatistics;
  created_at?: string;
  updated_at?: string;
}

export interface DepartmentOption {
  code: string;
  name: string;
}

export interface ReportOptionSummary {
  id: number;
  batch: string;
  program: string;
  ref_no: string;
  report_no?: string;
  report_date: string | null;
  is_draft: boolean;
  updated_at: string;
}

export const DEFAULT_DEPARTMENTS: DepartmentOption[] = [
  { code: "MCA", name: "MCA (Master of Computer Applications)" },
  { code: "COMP", name: "COMP (Computer Engineering)" },
  { code: "IT", name: "IT (Information Technology)" },
  { code: "AI&DS", name: "AI&DS (Artificial Intelligence & Data Science)" },
  { code: "AI&ML", name: "AI&ML (Artificial Intelligence & Machine Learning)" },
  { code: "CS&E", name: "CS&E (Computer Science & Engineering)" },
  { code: "E&CS", name: "E&CS (Electronics & Computer Science)" },
  { code: "E&TC", name: "E&TC (Electronics & Telecommunication)" },
  { code: "IoT", name: "IoT (Internet of Things)" },
  { code: "MECH", name: "MECH (Mechanical Engineering)" },
  { code: "CIVIL", name: "CIVIL (Civil Engineering)" },
  { code: "MME", name: "MME (Mechanical & Mechatronics)" },
  { code: "ALL", name: "ALL (Consolidated — All Departments)" },
];

export const DEFAULT_SIGNATORIES: SignatoriesMap = {
  clerk: { name: "Rajesh Singh", designation: "Sr.Clerk", date: "" },
  placement_officer: { name: "Rupali Mane", designation: "Dy.(Placement Officer)", date: "" },
  dean: { name: "Dr. Zahir Aalam", designation: "Dean(TP&IL)", date: "" },
  vice_principal: { name: "Dr. R.R. Sedamkar", designation: "Vice-Principal", date: "" },
};

export const PHASE_MONTHS_MAP: Record<"I" | "II" | "III", string[]> = {
  I: ["JUNE", "JULY", "AUG", "SEPT", "OCT", "NOV", "DEC"],
  II: ["JAN", "FEB", "MAR", "APR", "MAY"],
  III: ["JUNE", "JULY", "AUG", "SEPT", "OCT", "NOV", "DEC"],
};

export interface BranchProcessMetric {
  selected: number | string | null;
  appeared: number | string | null;
}

export interface MultiBranchPhaseProcess extends Phase1Process {
  phase?: "I" | "II" | "III";
  branches?: Record<string, BranchProcessMetric>;
}

export interface PhaseSubtotalRow {
  label: string;
  branches: Record<string, number>;
  total: number;
}

export interface Section02_03Data {
  section_02: {
    admitted: number;
    higher_studies: number;
    interested: number;
    eligible: number;
    not_eligible: number;
  };
  section_03: Record<string, { companies: number; placed: number }>;
}

export interface SummarySectionRow {
  key: string;
  label: string;
  branches: Record<string, number | string | null>;
  total: number | string | null;
  pct: string;
  history: Record<string, number | string | null>;
}

export interface SummarySectionBlock {
  id: string;
  title: string;
  rows: SummarySectionRow[];
}

export interface NbaComparativeData {
  years: string[];
  rows: Array<{
    key: string;
    label: string;
    values: Record<string, number | string | null>;
  }>;
  a3y: Array<{
    label: string;
    year: string;
    value: number;
    assessment_point: number;
  }>;
}

export interface AccreditingBodyRow {
  sr_no: number;
  agency: string;
  sections: boolean[];
}

export interface PhaseComparisonBatchBlock {
  total_admitted: number;
  opted_higher_studies: number;
  interested: number;
  eligible: number;
  companies_visited: number;
  monthly_data: Record<string, MonthData>;
  students_placed: number;
  sub_total: number;
  pct: number;
  total_ab?: number;
  off_campus_placed?: number;
  grand_total?: number;
  total_companies_visited?: number;
}

export interface SheetRefMeta {
  code: string;
  ref: string;
  title: string;
  subtitle?: string;
  revision: string;
  date: string;
  due_date: string;
  completion_date: string;
}

export interface ReportExtraMetadata {
  seed_version?: string;
  is_consolidated?: boolean;
  recalculated_from_edits?: boolean;
  branches?: string[];
  sheet_refs?: {
    report?: SheetRefMeta;
    phase_wise?: SheetRefMeta;
    company_list?: SheetRefMeta;
    register?: SheetRefMeta;
  };
  phase2_processes?: MultiBranchPhaseProcess[];
  phase3_processes?: MultiBranchPhaseProcess[];
  phase_subtotals?: Record<"I" | "II" | "III", PhaseSubtotalRow[]>;
  section02_03?: Record<"I" | "II" | "III", Section02_03Data>;
  summary_sections?: SummarySectionBlock[];
  nba_comparative?: NbaComparativeData;
  accrediting_bodies?: AccreditingBodyRow[];
  phase_comparison_batches?: Record<
    string,
    Record<"I" | "II" | "III", PhaseComparisonBatchBlock>
  >;
  company_list_summary?: Array<{
    label: string;
    values: Record<string, number | string>;
  }>;
  stipend_summary?: StatsSummaryBucket;
  branch_stats_override?: Record<string, number | string | null>;
  higher_studies_count?: number;
  entrepreneur_count?: number;
  companies_visited_override?: number;
}

export function getReportExtraMeta(
  report: PlacementReport
): ReportExtraMetadata {
  return (report.extra_metadata || {}) as ReportExtraMetadata;
}

export function calculateStats(values: number[]): StatsSummaryBucket {
  if (!values.length) {
    return { max: null, min: null, avg: null, median: null, mode: null };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  const avg = Number((sum / sorted.length).toFixed(4));
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0
      ? Number(((sorted[mid - 1] + sorted[mid]) / 2).toFixed(4))
      : sorted[mid];

  const counts: Record<number, number> = {};
  let maxFreq = 0;
  let modeVal = sorted[0];
  for (const v of sorted) {
    counts[v] = (counts[v] || 0) + 1;
    if (counts[v] > maxFreq) {
      maxFreq = counts[v];
      modeVal = v;
    }
  }
  return {
    max: sorted[sorted.length - 1],
    min: sorted[0],
    avg,
    median,
    mode: modeVal,
  };
}

const MULTI_TIER_COMPANY_PREFIXES = [
  "infosys",
  "tata consultancy",
  "tcs",
  "capgemini",
  "accenture",
  "cognizant",
  "wipro",
  "ltimindtree",
  "l&t",
];

/** Match backend `normalize_base_company` grouping so Phase-I company counts stay identical. */
export function normalizeBaseCompany(name: string): string {
  const raw = (name || "").replace(/\s+/g, " ").trim();
  if (!raw) return "";
  const lower = raw.toLowerCase();
  for (const prefix of MULTI_TIER_COMPANY_PREFIXES) {
    if (lower.startsWith(prefix)) {
      return prefix;
    }
  }
  if (raw.includes("-") && !lower.endsWith("-")) {
    const head = raw.split("-", 1)[0].trim().toLowerCase();
    if (head.length >= 3) {
      return head;
    }
  }
  return lower;
}

/** Count distinct visited companies in Phase-I matching parent-employer grouping. */
export function countUniquePhase1Companies(processes: Phase1Process[]): number {
  if (!processes.length) return 0;
  const companies = new Set<string>();
  for (const p of processes) {
    const base = normalizeBaseCompany(p.name_of_employer || "");
    if (base) {
      companies.add(base);
    }
  }
  return companies.size;
}

/** Tag duplicate student UIDs with `dual_offer = true` and normalize sequential `sr_no`. */
export function normalizeEntriesWithDualOffers(
  entries: PlacementRegisterEntry[]
): { entries: PlacementRegisterEntry[]; uniqueStudents: number; dualStudents: number } {
  const uidCounts = new Map<string, number>();
  for (const e of entries) {
    const key = (e.tnp_uid || e.student_name || "").trim().toUpperCase();
    if (key) {
      uidCounts.set(key, (uidCounts.get(key) || 0) + 1);
    }
  }

  const seen = new Set<string>();
  const normalized = entries.map((e, idx) => {
    const key = (e.tnp_uid || e.student_name || "").trim().toUpperCase();
    const isRepeat = key ? seen.has(key) : false;
    if (key) seen.add(key);
    return {
      ...e,
      sr_no: idx + 1,
      dual_offer: Boolean(e.dual_offer || isRepeat),
    };
  });

  let dualStudents = 0;
  for (const cnt of uidCounts.values()) {
    if (cnt > 1) dualStudents += 1;
  }

  return {
    entries: normalized,
    uniqueStudents: uidCounts.size || normalized.length,
    dualStudents,
  };
}

/** Merge PlacementRegister offers into Phase-I rows locally without dropping In-Process drives. */
export function buildPhase1ProcessesFromEntries(
  entries: PlacementRegisterEntry[],
  existingProcesses: Phase1Process[] = []
): Phase1Process[] {
  const companySrMap = new Map<string, number>();
  let maxSr = 0;

  for (const p of existingProcesses) {
    const sr = Number(p.sr_no) || 0;
    if (sr > maxSr) maxSr = sr;
    const base = normalizeBaseCompany(p.name_of_employer || "");
    if (base && sr > 0 && !companySrMap.has(base)) {
      companySrMap.set(base, sr);
    }
  }

  const groupMap = new Map<string, Phase1Process>();
  for (const e of entries) {
    const base = normalizeBaseCompany(e.employer_name);
    if (!base) continue;
    const sal = e.salary_lpa != null ? Number(e.salary_lpa).toFixed(2) : "0.00";
    const key = `${e.employer_name.trim()}|${e.employer_category}|${e.placement_type}|${sal}`;
    if (!groupMap.has(key)) {
      groupMap.set(key, {
        sr_no: companySrMap.get(base) || 0,
        notice_month: "",
        date_of_process: e.employer_visit_date || "—",
        name_of_employer: e.employer_name.trim(),
        employer_category: e.employer_category || "CAT-3",
        type_of_placement: e.placement_type || "Regular",
        salary_lpa: sal,
        selected: 0,
        appeared: 0,
        pct_age: "—",
      });
    }
    const g = groupMap.get(key)!;
    g.selected += 1;
    g.appeared = Math.max(g.appeared, g.selected);
  }

  const consumed = new Set<string>();
  const out: Phase1Process[] = existingProcesses.map((p) => {
    const pBase = normalizeBaseCompany(p.name_of_employer || "");
    let matchedCount = 0;
    let matched = false;
    for (const [k, row] of groupMap.entries()) {
      if (consumed.has(k)) continue;
      const rBase = normalizeBaseCompany(row.name_of_employer);
      const exact = row.name_of_employer.toLowerCase() === (p.name_of_employer || "").trim().toLowerCase();
      if (exact || (pBase && rBase === pBase && row.employer_category === p.employer_category && row.type_of_placement === p.type_of_placement)) {
        matchedCount += row.selected;
        consumed.add(k);
        matched = true;
      }
    }
    const sel = matched ? matchedCount : (Number(p.selected) || 0);
    const app = Math.max(Number(p.appeared) || 0, sel);
    return {
      ...p,
      selected: sel,
      appeared: app,
      pct_age: app > 0 && sel > 0 ? `${((sel / app) * 100).toFixed(2)}%` : (p.pct_age || "In Process"),
    };
  });

  for (const [k, row] of groupMap.entries()) {
    if (consumed.has(k)) continue;
    const base = normalizeBaseCompany(row.name_of_employer);
    let sr = companySrMap.get(base) || 0;
    if (!sr) {
      maxSr += 1;
      sr = maxSr;
      companySrMap.set(base, sr);
    }
    out.push({
      ...row,
      sr_no: sr,
      pct_age: row.appeared > 0 ? `${((row.selected / row.appeared) * 100).toFixed(2)}%` : "In Process",
    });
  }

  return out;
}

export interface MasterSheetRow {
  id?: number | null;
  _clientId?: string;
  sr_no: number;
  uid: string;
  roll_no: string;
  student_name: string;
  branch: string;
  division: string;
  batch: string;
  academic_year: string;
  consent: string;
  opt_out: boolean;
  higher_studies: boolean;
  eligible: boolean;
  is_kt: boolean;
  is_blacklisted: boolean;
  cgpa: number | null;
  employer_name: string;
  employer_category: string;
  placement_type: string;
  placement_status: string;
  selected: boolean | null;
  appeared: number | null;
  salary_lpa: number | null;
  stipend_offered: string;
  visit_date: string;
  notice_month: string;
  num_offers: number | null;
  dual_offer: boolean;
  campus_on_off: string;
  date_of_joining: string | null;
  first_visit_year: string;
  mnc_status: string;
  criteria_yes_no: string;
  technical_yes_no: string;
  remark: string;
}

export interface MasterSheetCohortCounts {
  admitted_final_year: number;
  opt_out: number;
  interested: number;
  eligible: number;
  not_eligible: number;
}

export type MasterCountMode = "auto" | "manual";

export interface MasterSheetResponse {
  exists_in_db: boolean;
  report_id: number | null;
  batch: string;
  program: string;
  count_mode: MasterCountMode;
  cohort_counts: MasterSheetCohortCounts;
  row_student_counts: MasterSheetCohortCounts;
  rows: MasterSheetRow[];
  statistics: ReportStatistics | null;
  updated_at: string | null;
}

export interface MasterSheetValidationIssue {
  rowIndex: number;
  srNo: number;
  field: string;
  severity: "error" | "warning";
  message: string;
  fixType?: "convert_rupees_to_lpa" | "align_branch";
}

export function inferCategoryFromSalary(
  salaryLpa: number | null,
  fallback = "CAT-3"
): "CAT-1" | "CAT-2" | "CAT-3" {
  if (salaryLpa != null && Number.isFinite(salaryLpa) && salaryLpa > 0) {
    if (salaryLpa >= 10) return "CAT-1";
    if (salaryLpa >= 5) return "CAT-2";
    return "CAT-3";
  }
  if (fallback === "CAT-1" || fallback === "CAT-2" || fallback === "CAT-3") {
    return fallback;
  }
  return "CAT-3";
}

const MONTH_LABEL_BY_NUM = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** Extract notice month label from a visit date string such as '12/08/2026' or '2026-08-12'. */
export function deriveMonthFromVisitDate(raw: string): string {
  const s = (raw || "").trim();
  if (!s || s === "—" || s === "-") return "";
  const token = s.split(/[&,;]/)[0]?.trim() || s;
  const iso = token.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) {
    const m = Number(iso[2]);
    return m >= 1 && m <= 12 ? MONTH_LABEL_BY_NUM[m - 1] : "";
  }
  const dmy = token.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (dmy) {
    const m = Number(dmy[2]);
    return m >= 1 && m <= 12 ? MONTH_LABEL_BY_NUM[m - 1] : "";
  }
  return "";
}

function normalizeDeptStem(raw: string): string {
  const stem = (raw || "").split(/[/\-\s]+/)[0].trim().toUpperCase();
  const aliases: Record<string, string> = {
    CMPN: "COMP",
    CS: "COMP",
    AIDS: "AI&DS",
    AIML: "AI&ML",
    EXTC: "E&TC",
    ENTC: "E&TC",
    ECS: "E&CS",
    ELEX: "E&CS",
    CSE: "CS&E",
    IOT: "IoT",
  };
  return aliases[stem] || stem;
}

export function recomputeMasterSheetRealtime(
  rows: MasterSheetRow[],
  currentProgram: string
): {
  normalizedRows: MasterSheetRow[];
  rowCounts: MasterSheetCohortCounts;
  uniquePlaced: number;
  totalOffers: number;
  dualOfferStudents: number;
  companiesVisited: number;
  inProcessDrives: number;
  avgSalary: number | null;
  maxSalary: number | null;
  issues: MasterSheetValidationIssue[];
} {
  const issues: MasterSheetValidationIssue[] = [];
  const students = new Map<string, { optOut: boolean; eligible: boolean }>();
  const placedKeysSeen = new Set<string>();
  const offerCountsPerStudent = new Map<string, number>();
  const duplicateOfferCheck = new Map<string, number>();
  const companyBases = new Set<string>();
  const inProcessBases = new Set<string>();
  const placedSalaries: number[] = [];

  let totalOffers = 0;

  // Pass 1: aggregate student roster denominators & offer counts per UID
  rows.forEach((r, idx) => {
    const srNo = idx + 1;
    const uid = (r.uid || "").trim();
    const stuName = (r.student_name || "").trim();
    const emp = (r.employer_name || "").trim();
    const stuKey = (uid || stuName).toUpperCase();

    if (stuKey) {
      const cLow = (r.consent || "").toLowerCase();
      const optOut =
        Boolean(r.opt_out) ||
        Boolean(r.higher_studies) ||
        cLow.includes("higher") ||
        cLow.includes("opt") ||
        cLow.includes("entrepreneur") ||
        cLow.includes("not interest");
      const elig = !optOut && !r.is_kt && !r.is_blacklisted && r.eligible !== false;
      const existing = students.get(stuKey);
      if (existing) {
        if (optOut) {
          existing.optOut = true;
          existing.eligible = false;
        } else if (!elig) {
          existing.eligible = false;
        }
      } else {
        students.set(stuKey, { optOut, eligible: elig });
      }
    }

    const isSelected = r.placement_status === "Selected";
    if (isSelected) {
      totalOffers += 1;
      if (stuKey) {
        offerCountsPerStudent.set(stuKey, (offerCountsPerStudent.get(stuKey) || 0) + 1);
      }
      if (!emp) {
        issues.push({
          rowIndex: idx,
          srNo,
          field: "employer_name",
          severity: "error",
          message: "Selected student row must specify an Employer Name.",
        });
      }
      if (!uid && !stuName) {
        issues.push({
          rowIndex: idx,
          srNo,
          field: "student_name",
          severity: "error",
          message: "Selected row must have Student Name or T&P UID.",
        });
      }
      if (r.opt_out || r.higher_studies) {
        issues.push({
          rowIndex: idx,
          srNo,
          field: "placement_status",
          severity: "error",
          message: "Opt-Out / Higher Studies student cannot be marked Selected.",
        });
      }
      if (uid && emp) {
        const dupKey = `${uid.toUpperCase()}|${emp.toLowerCase()}|${(r.placement_type || "Regular").toLowerCase()}`;
        const prevSr = duplicateOfferCheck.get(dupKey);
        if (prevSr != null) {
          issues.push({
            rowIndex: idx,
            srNo,
            field: "employer_name",
            severity: "error",
            message: `Duplicate Selected offer for ${uid} at ${emp} (matches row #${prevSr}).`,
          });
        } else {
          duplicateOfferCheck.set(dupKey, srNo);
        }
      }
      if (r.salary_lpa != null && r.salary_lpa > 0 && r.salary_lpa < 1000) {
        placedSalaries.push(r.salary_lpa);
      }
    }

    if (r.salary_lpa != null && r.salary_lpa >= 10000) {
      issues.push({
        rowIndex: idx,
        srNo,
        field: "salary_lpa",
        severity: "warning",
        message: `Salary ${r.salary_lpa} looks like INR rupees instead of LPA.`,
        fixType: "convert_rupees_to_lpa",
      });
    } else if (r.salary_lpa != null && r.salary_lpa < 0) {
      issues.push({
        rowIndex: idx,
        srNo,
        field: "salary_lpa",
        severity: "error",
        message: "Salary (LPA) cannot be negative.",
      });
    }

    if (r.cgpa != null && (r.cgpa < 0 || r.cgpa > 10)) {
      issues.push({
        rowIndex: idx,
        srNo,
        field: "cgpa",
        severity: "error",
        message: "CGPA must be between 0.00 and 10.00.",
      });
    }

    if (
      currentProgram &&
      currentProgram.toUpperCase() !== "ALL" &&
      (r.branch || "").trim()
    ) {
      const rowStem = normalizeDeptStem(r.branch);
      const targetStem = normalizeDeptStem(currentProgram);
      if (rowStem && targetStem && rowStem !== targetStem) {
        issues.push({
          rowIndex: idx,
          srNo,
          field: "branch",
          severity: "warning",
          message: `Branch '${r.branch}' belongs to ${rowStem}, current view is ${currentProgram}.`,
          fixType: "align_branch",
        });
      }
    }

    if (emp) {
      const base = normalizeBaseCompany(emp);
      if (base) {
        companyBases.add(base);
        if (r.placement_status === "In Process") {
          inProcessBases.add(base);
        }
      }
    }
  });

  // Pass 2: tag sequential sr_no and repeat dual offers
  const normalizedRows: MasterSheetRow[] = rows.map((r, idx) => {
    const uid = (r.uid || "").trim();
    const stuName = (r.student_name || "").trim();
    const stuKey = (uid || stuName).toUpperCase();
    const isSelected = r.placement_status === "Selected";
    let isDual = false;
    if (isSelected && stuKey) {
      isDual = placedKeysSeen.has(stuKey);
      placedKeysSeen.add(stuKey);
    }
    return {
      ...r,
      sr_no: idx + 1,
      dual_offer: isDual,
    };
  });

  let optOutCount = 0;
  let eligibleCount = 0;
  for (const st of students.values()) {
    if (st.optOut) optOutCount += 1;
    else if (st.eligible) eligibleCount += 1;
  }
  const admitted = students.size;
  const interested = Math.max(0, admitted - optOutCount);
  const notEligible = Math.max(0, interested - eligibleCount);

  let dualOfferStudents = 0;
  for (const cnt of offerCountsPerStudent.values()) {
    if (cnt > 1) dualOfferStudents += 1;
  }

  const salBucket = calculateStats(placedSalaries);

  return {
    normalizedRows,
    rowCounts: {
      admitted_final_year: admitted,
      opt_out: optOutCount,
      interested,
      eligible: eligibleCount,
      not_eligible: notEligible,
    },
    uniquePlaced: offerCountsPerStudent.size,
    totalOffers,
    dualOfferStudents,
    companiesVisited: companyBases.size,
    inProcessDrives: inProcessBases.size,
    avgSalary: salBucket.avg,
    maxSalary: salBucket.max,
    issues,
  };
}
