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
  placement_type: "Regular" | "HackwithInfy" | "AEDP" | "PLI" | "OJT" | "Off-Campus";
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
  II: ["JAN", "FEB", "MAR"],
  III: ["APR", "MAY"],
};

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
