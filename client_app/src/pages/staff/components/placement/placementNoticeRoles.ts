import type { NoticeTableRow } from "@/pages/placement_officer/components/notice";

export type ProgrammeType = "" | "Regular" | "PLI" | "AEDP" | "Both";
export type PlacementBatch = "" | "2026" | "2027" | "2028" | "2029" | "2030";
export type RoleTableLayout = "horizontal" | "vertical";
export type NoticeSpacingPreset = "compact" | "standard" | "relaxed" | "custom";

export interface NoticeLayoutSpacing {
  preset: NoticeSpacingPreset;
  fieldGapPx: number;
  lineHeight: number;
  signatureGapLines: number;
}

export const NOTICE_SPACING_PRESETS: Record<
  Exclude<NoticeSpacingPreset, "custom">,
  Omit<NoticeLayoutSpacing, "preset">
> = {
  compact: { fieldGapPx: 4, lineHeight: 1.28, signatureGapLines: 1 },
  standard: { fieldGapPx: 7, lineHeight: 1.42, signatureGapLines: 2 },
  relaxed: { fieldGapPx: 12, lineHeight: 1.58, signatureGapLines: 3 },
};

export const DEFAULT_NOTICE_SPACING: NoticeLayoutSpacing = {
  preset: "standard",
  ...NOTICE_SPACING_PRESETS.standard,
};

const clamp = (val: number, min: number, max: number) => Math.min(max, Math.max(min, val));

export const normalizeNoticeSpacing = (raw: unknown): NoticeLayoutSpacing => {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_NOTICE_SPACING };
  const obj = raw as Partial<NoticeLayoutSpacing>;
  const preset: NoticeSpacingPreset =
    obj.preset === "compact" || obj.preset === "standard" || obj.preset === "relaxed"
      ? obj.preset
      : "custom";
  const base =
    preset !== "custom" ? NOTICE_SPACING_PRESETS[preset] : NOTICE_SPACING_PRESETS.standard;
  return {
    preset,
    fieldGapPx: clamp(
      typeof obj.fieldGapPx === "number" && !Number.isNaN(obj.fieldGapPx)
        ? obj.fieldGapPx
        : base.fieldGapPx,
      2,
      24
    ),
    lineHeight: clamp(
      typeof obj.lineHeight === "number" && !Number.isNaN(obj.lineHeight)
        ? Number(obj.lineHeight.toFixed(2))
        : base.lineHeight,
      1.15,
      1.9
    ),
    signatureGapLines: clamp(
      typeof obj.signatureGapLines === "number" && !Number.isNaN(obj.signatureGapLines)
        ? Math.round(obj.signatureGapLines)
        : base.signatureGapLines,
      0,
      12
    ),
  };
};

export const PROGRAMME_TYPE_OPTIONS: Array<{ value: Exclude<ProgrammeType, "">; label: string }> = [
  { value: "Regular", label: "Regular (Placement Drive)" },
  { value: "PLI", label: "PLI" },
  { value: "AEDP", label: "AEDP" },
  { value: "Both", label: "Both" },
];

export const PLACEMENT_BATCH_OPTIONS: Array<Exclude<PlacementBatch, "">> = [
  "2026",
  "2027",
  "2028",
  "2029",
  "2030",
];

export const isPlacementBatch = (value: unknown): value is Exclude<PlacementBatch, ""> =>
  typeof value === "string" &&
  (PLACEMENT_BATCH_OPTIONS as string[]).includes(value.trim());

export const normalizePlacementBatches = (value: unknown): Array<Exclude<PlacementBatch, "">> => {
  const tokens: string[] = Array.isArray(value)
    ? value.flatMap((v) => String(v ?? "").split(/[,/|]+|\s+/))
    : typeof value === "string" || typeof value === "number"
      ? String(value).split(/[,/|]+|\s+/)
      : [];
  const validSet = new Set<string>();
  for (const tok of tokens) {
    const clean = tok.trim();
    if ((PLACEMENT_BATCH_OPTIONS as string[]).includes(clean)) {
      validSet.add(clean);
    }
  }
  return PLACEMENT_BATCH_OPTIONS.filter((b) => validSet.has(b));
};

export const formatPlacementBatchDisplay = (batches: string[]): string =>
  normalizePlacementBatches(batches).join(" / ");

export const normalizePlacementBatch = (value: unknown): PlacementBatch => {
  const list = normalizePlacementBatches(value);
  return list.length > 0 ? list[0] : "";
};

const toBatchDisplay = (batchOrBatches: string | string[] | undefined): string => {
  if (Array.isArray(batchOrBatches)) {
    return formatPlacementBatchDisplay(batchOrBatches);
  }
  const normalized = normalizePlacementBatches(batchOrBatches);
  if (normalized.length > 0) return normalized.join(" / ");
  return typeof batchOrBatches === "string" ? batchOrBatches.trim() : "";
};

/**
 * Generates the exact prescribed Placement Notice Recipient (To) line.
 * Never returns null, undefined, NaN, or a duplicate "To:" prefix.
 */
export const generatePlacementRecipient = (batch: string | string[]): string => {
  const display = toBatchDisplay(batch);
  if (!display) return "";
  return `All concerned Students of ${display} Batch`;
};

/**
 * Generates the standard Placement Notice introduction sentence.
 */
export const generatePlacementIntro = (
  batch: string | string[],
  companyName?: string
): string => {
  const cleanBatch = toBatchDisplay(batch);
  const cleanCompany = (companyName || "").trim();
  if (cleanBatch && cleanCompany) {
    return `It is for the information of the ${cleanBatch} batch students that ${cleanCompany} is planning to conduct a Placement Drive for TCET students.`;
  }
  if (cleanCompany) {
    return `All eligible and interested students are hereby informed that ${cleanCompany} is conducting a campus recruitment drive.`;
  }
  if (cleanBatch) {
    return `It is for the information of the ${cleanBatch} batch students that a Placement Drive is being planned for TCET students.`;
  }
  return "";
};

const AUTO_INTRO_BATCH_PATTERN =
  /^It is for the information of the [\d\s,/]+ batch students that /i;
const AUTO_INTRO_LEGACY_PATTERN =
  /^All eligible and interested students (?:of [\d\s,/]+ batch )?are hereby informed that /i;

export const isAutoGeneratedPlacementIntro = (intro: string): boolean => {
  const trimmed = (intro || "").trim();
  if (!trimmed) return true;
  return AUTO_INTRO_BATCH_PATTERN.test(trimmed) || AUTO_INTRO_LEGACY_PATTERN.test(trimmed);
};

/**
 * Synchronizes only the batch year(s) inside an automatically generated introduction
 * (never modifies unrelated dates, salaries, reference numbers, or manual text).
 */
export const syncPlacementIntroWithBatch = (
  currentIntro: string,
  nextBatch: string | string[],
  companyName: string,
  introIsAuto: boolean
): string => {
  const cleanBatch = toBatchDisplay(nextBatch);
  const trimmed = (currentIntro || "").trim();

  if (!cleanBatch) {
    if (introIsAuto && isAutoGeneratedPlacementIntro(trimmed)) {
      return generatePlacementIntro("", companyName);
    }
    return currentIntro;
  }

  if (!trimmed || (introIsAuto && isAutoGeneratedPlacementIntro(trimmed))) {
    return generatePlacementIntro(cleanBatch, companyName);
  }

  if (AUTO_INTRO_BATCH_PATTERN.test(trimmed)) {
    return currentIntro.replace(
      /(It is for the information of the )[\d\s,/]+( batch students that )/i,
      `$1${cleanBatch}$2`
    );
  }

  if (/^All eligible and interested students of [\d\s,/]+ batch are hereby informed that /i.test(trimmed)) {
    return currentIntro.replace(
      /(All eligible and interested students of )[\d\s,/]+( batch are hereby informed that )/i,
      `$1${cleanBatch}$2`
    );
  }

  if (/^All eligible and interested students are hereby informed that /i.test(trimmed)) {
    return currentIntro.replace(
      /^(All eligible and interested students) (are hereby informed that )/i,
      `$1 of ${cleanBatch} batch $2`
    );
  }

  return currentIntro;
};

export interface PlacementRoleItem {
  id: string;
  designation: string;
  batch: string;
  offer_type: string;
  job_profile: string;
  job_description: string;
  roles_responsibilities: string;
  skills: string;
  eligibility_criteria: string;
  location: string;
  internship_duration: string;
  stipend: string;
  compensation: string;
  mode: string;
  additional_requirements: string;
}

const MISSING_VALUE_SET = new Set([
  "NA",
  "N/A",
  "NONE",
  "NULL",
  "-",
  "N.A.",
  "NOT APPLICABLE",
  "NOT SPECIFIED",
  "N / A",
]);

let roleSeq = 0;
export const nextRoleId = (): string => {
  roleSeq += 1;
  return `placement-role-${Date.now()}-${roleSeq}`;
};

export const createEmptyPlacementRole = (
  overrides: Partial<PlacementRoleItem> = {}
): PlacementRoleItem => ({
  id: overrides.id || nextRoleId(),
  designation: overrides.designation || "",
  batch: overrides.batch || "",
  offer_type: overrides.offer_type || "",
  job_profile: overrides.job_profile || "",
  job_description: overrides.job_description || "",
  roles_responsibilities: overrides.roles_responsibilities || "",
  skills: overrides.skills || "",
  eligibility_criteria: overrides.eligibility_criteria || "",
  location: overrides.location || "",
  internship_duration: overrides.internship_duration || "",
  stipend: overrides.stipend || "",
  compensation: overrides.compensation || "",
  mode: overrides.mode || "",
  additional_requirements: overrides.additional_requirements || "",
});

/**
 * Generates the exact prescribed Placement Notice Subject string.
 * Never returns null, undefined, or a hanging "by " suffix.
 */
export const generatePlacementSubject = (
  programmeType: ProgrammeType,
  companyName?: string
): string => {
  const cleanCompany = (companyName || "").trim();
  if (!programmeType || !cleanCompany) return "";
  switch (programmeType) {
    case "Regular":
      return `Registrations for Placement Drive by ${cleanCompany}`;
    case "PLI":
      return `Registrations for Placement Linked Internship (PLI) Cum Placement Drive by ${cleanCompany}`;
    case "AEDP":
      return `Registrations for Apprenticeship Embedded Degree Program (AEDP) Cum Placement Drive by ${cleanCompany}`;
    case "Both":
      return `Registrations for Placement Linked Internship (PLI)/ AEDP Cum Placement Drive by ${cleanCompany}`;
    default:
      return "";
  }
};

export const getPlacementSubjectPlaceholder = (programmeType: ProgrammeType): string => {
  switch (programmeType) {
    case "Regular":
      return "Registrations for Placement Drive by {Company Name}";
    case "PLI":
      return "Registrations for Placement Linked Internship (PLI) Cum Placement Drive by {Company Name}";
    case "AEDP":
      return "Registrations for Apprenticeship Embedded Degree Program (AEDP) Cum Placement Drive by {Company Name}";
    case "Both":
      return "Registrations for Placement Linked Internship (PLI)/ AEDP Cum Placement Drive by {Company Name}";
    default:
      return "Select Programme Type and enter Company Name to auto-generate subject";
  }
};

export const isProgrammeType = (value: unknown): value is Exclude<ProgrammeType, ""> =>
  value === "Regular" || value === "PLI" || value === "AEDP" || value === "Both";

export const normalizeRoleTableLayout = (value: unknown): RoleTableLayout =>
  value === "vertical" ? "vertical" : "horizontal";

/**
 * Determines whether a role entry contains meaningful content to render.
 */
export const isPlacementRoleActive = (role: PlacementRoleItem): boolean => {
  return Boolean(
    role.designation.trim() ||
      role.batch.trim() ||
      role.job_profile.trim() ||
      role.job_description.trim() ||
      role.roles_responsibilities.trim() ||
      role.skills.trim() ||
      role.eligibility_criteria.trim() ||
      role.location.trim() ||
      role.internship_duration.trim() ||
      role.stipend.trim() ||
      role.compensation.trim() ||
      role.mode.trim() ||
      role.additional_requirements.trim()
  );
};

export const cleanPlacementRoles = (roles: PlacementRoleItem[]): PlacementRoleItem[] =>
  roles.map((r) => ({
    ...r,
    id: r.id || nextRoleId(),
    designation: (r.designation || "").trim(),
    batch: (r.batch || "").trim(),
    offer_type: (r.offer_type || "").trim(),
    job_profile: (r.job_profile || "").trim(),
    job_description: (r.job_description || "").trim(),
    roles_responsibilities: (r.roles_responsibilities || "").trim(),
    skills: (r.skills || "").trim(),
    eligibility_criteria: (r.eligibility_criteria || "").trim(),
    location: (r.location || "").trim(),
    internship_duration: (r.internship_duration || "").trim(),
    stipend: (r.stipend || "").trim(),
    compensation: (r.compensation || "").trim(),
    mode: (r.mode || "").trim(),
    additional_requirements: (r.additional_requirements || "").trim(),
  }));

export const splitBulletLines = (text?: string | string[]): string[] => {
  if (!text) return [];
  const entries = Array.isArray(text) ? text : [text];
  const lines: string[] = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== "string") continue;
    for (const rawLine of entry.split(/\r?\n/)) {
      const cleaned = rawLine
        .trim()
        .replace(/^[•\-*\s]+/, "")
        .replace(/^\d+[.)]\s*/, "")
        .trim();
      if (!cleaned) continue;
      if (MISSING_VALUE_SET.has(cleaned.toUpperCase())) continue;
      lines.push(cleaned);
    }
  }
  return lines;
};

/**
 * Projects structured placement roles into the legacy NoticeTableRow[] shape
 * expected by `table_data` and the centralized PlacementNoticeRecord sync.
 */
export const roleItemsToTableRows = (roles: PlacementRoleItem[]): NoticeTableRow[] =>
  roles
    .filter(isPlacementRoleActive)
    .map((r) => ({
      type: r.offer_type.trim() || "Regular",
      salary: r.compensation.trim() || r.stipend.trim() || "",
      position: r.designation.trim() || r.job_profile.trim() || "",
    }));

/**
 * Backward-compatibility converter for legacy drafts/snapshots that saved only
 * `table_data` without `custom_data.placement_roles`.
 */
export const legacyNoticeToPlacementRoles = (
  tableData: unknown,
  legacyExtras?: {
    roles_responsibilities?: string;
    skill_required?: string;
    location?: string;
  }
): PlacementRoleItem[] => {
  const rows = Array.isArray(tableData) ? tableData : [];
  if (rows.length === 0) return [];

  const isSingle = rows.length === 1;
  const normalizedSkills = legacyExtras?.skill_required
    ? legacyExtras.skill_required
        .split(/\r?\n|,/)
        .map((s) => s.trim())
        .filter(Boolean)
        .join("\n")
    : "";

  return rows.map((row: any) =>
    createEmptyPlacementRole({
      designation: String(row?.position || row?.role || "").trim(),
      offer_type: String(row?.type || "Regular").trim(),
      compensation: String(row?.salary || row?.ctc || "").trim(),
      roles_responsibilities: isSingle ? String(legacyExtras?.roles_responsibilities || "").trim() : "",
      skills: isSingle ? normalizedSkills : "",
      location: "",
    })
  );
};

/**
 * Splits an array of roles into balanced horizontal table column groups so
 * columns stay readable within A4 portrait printable width (188mm).
 */
export const chunkRolesForHorizontalTable = <T,>(items: T[], maxColsPerGroup = 3): T[][] => {
  if (items.length <= maxColsPerGroup) return items.length > 0 ? [items] : [];
  const groupCount = Math.ceil(items.length / maxColsPerGroup);
  const baseSize = Math.floor(items.length / groupCount);
  const remainder = items.length % groupCount;
  const groups: T[][] = [];
  let cursor = 0;
  for (let i = 0; i < groupCount; i += 1) {
    const size = baseSize + (i < remainder ? 1 : 0);
    groups.push(items.slice(cursor, cursor + size));
    cursor += size;
  }
  return groups;
};
