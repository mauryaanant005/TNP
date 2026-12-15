export interface NotificationItem {
  id: number;
  title: string;
  message: string;
  category: string;
  target_audience: string;
  target_departments?: string[];
  target_academic_years?: string[];
  files?: string | null;
  created_at: string;
  updated_at?: string;
  creator?: string;
  creator_name?: string;
  is_read: boolean;
  is_creator?: boolean;
}

export const PRIMARY_NAVY = "#153f74";
export const PRIMARY_NAVY_HOVER = "#0f2e55";

export const MAX_FILE_SIZE_MB = 10;
export const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;

export const ALLOWED_EXTENSIONS = [
  "pdf",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "ppt",
  "pptx",
  "jpg",
  "jpeg",
  "png",
  "gif",
  "webp",
  "txt",
  "csv",
] as const;

export const CATEGORY_OPTIONS = [
  { value: "general", label: "General" },
  { value: "training", label: "Training" },
  { value: "placement", label: "Placement" },
  { value: "internship", label: "Internship" },
  { value: "resource", label: "Resource" },
] as const;

export const CATEGORY_LABEL_MAP: Record<string, string> = {
  general: "General",
  training: "Training",
  placement: "Placement",
  internship: "Internship",
  resource: "Resource",
};

export const AUDIENCE_LABEL_MAP: Record<string, string> = {
  all_students: "All Students",
  all_faculty: "All Faculty",
  all_staff: "All Staff",
  all_placement_officers: "All Placement Officers",
  all_training_officers: "All Training Officers",
  all_internship_officers: "All Internship Officers",
  department_students: "Department Students",
  year_students: "Year-specific Students",
  department_faculty: "Department Faculty",
  all_users: "All Users",
};

export const ROLE_AUDIENCE_OPTIONS: Record<string, { value: string; label: string }[]> = {
  system_admin: Object.entries(AUDIENCE_LABEL_MAP).map(([value, label]) => ({ value, label })),
  principal: Object.entries(AUDIENCE_LABEL_MAP).map(([value, label]) => ({ value, label })),
  staff: [
    { value: "all_students", label: "All Students" },
    { value: "department_students", label: "Department Students" },
    { value: "year_students", label: "Year-specific Students" },
    { value: "all_faculty", label: "All Faculty" },
    { value: "department_faculty", label: "Department Faculty" },
    { value: "all_staff", label: "All Staff" },
    { value: "all_users", label: "All Users" },
  ],
  department_coordinator: [
    { value: "department_students", label: "Department Students" },
    { value: "department_faculty", label: "Department Faculty" },
    { value: "all_students", label: "All Students" },
    { value: "all_faculty", label: "All Faculty" },
  ],
  placement_officer: [
    { value: "all_students", label: "All Students" },
    { value: "department_students", label: "Department Students" },
    { value: "year_students", label: "Year-specific Students" },
  ],
  training_officer: [
    { value: "all_students", label: "All Students" },
    { value: "department_students", label: "Department Students" },
    { value: "year_students", label: "Year-specific Students" },
    { value: "all_faculty", label: "All Faculty" },
    { value: "department_faculty", label: "Department Faculty" },
  ],
  internship_officer: [
    { value: "all_students", label: "All Students" },
    { value: "department_students", label: "Department Students" },
    { value: "year_students", label: "Year-specific Students" },
  ],
  faculty: [
    { value: "department_students", label: "Department Students" },
    { value: "department_faculty", label: "Department Faculty" },
  ],
  program_coordinator: [
    { value: "all_students", label: "All Students" },
    { value: "department_students", label: "Department Students" },
    { value: "year_students", label: "Year-specific Students" },
    { value: "all_faculty", label: "All Faculty" },
    { value: "department_faculty", label: "Department Faculty" },
  ],
};

export const DEPARTMENT_OPTIONS = [
  "COMP",
  "IT",
  "AI&DS",
  "AI&ML",
  "CS&E",
  "E&TC",
  "E&CS",
  "MECH",
  "CIVIL",
  "MCA",
];

export const ACADEMIC_YEAR_OPTIONS = ["FE", "SE", "TE", "BE", "FY", "SY"];

export const canCreateNotification = (role?: string | null): boolean =>
  Boolean(role && role !== "student" && role in ROLE_AUDIENCE_OPTIONS);

export const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

export const formatAudienceSummary = (item: NotificationItem): string => {
  if (
    item.target_departments &&
    item.target_departments.includes("__eligible__")
  ) {
    return "Eligible Students";
  }
  const base = AUDIENCE_LABEL_MAP[item.target_audience] || item.target_audience;
  const parts: string[] = [base];
  if (item.target_departments && item.target_departments.length > 0) {
    parts.push(item.target_departments.join(", "));
  }
  if (item.target_academic_years && item.target_academic_years.length > 0) {
    parts.push(item.target_academic_years.join(", "));
  }
  return parts.join(" · ");
};
