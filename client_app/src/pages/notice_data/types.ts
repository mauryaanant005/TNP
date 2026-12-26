export type RegisterSlug =
  | "placement"
  | "internship"
  | "training"
  | "infrastructure"
  | "duty-chart";

export interface PaginatedResponse<T> {
  count: number;
  total_pages: number;
  current_page: number;
  page_size: number;
  last_synced_at: string;
  results: T[];
}

export interface AuditEntry {
  id: number;
  action: string;
  version_number: number | null;
  performed_by_name: string;
  performed_by_email: string;
  timestamp: string;
  details: Record<string, unknown>;
}

export interface SyncLogEntry {
  id: number;
  notice: number;
  notice_subject: string;
  notice_sr_no: string;
  category: string;
  event_type: string;
  status: "SUCCESS" | "FAILED" | "SKIPPED";
  version_number: number | null;
  records_created: number;
  records_updated: number;
  records_deactivated: number;
  error_message: string;
  details: Record<string, unknown>;
  triggered_by_name: string;
  triggered_by_email: string;
  created_at: string;
}

export interface OverviewResponse {
  allowed_categories: string[];
  can_view_sync_logs: boolean;
  can_trigger_resync: boolean;
  counts: {
    total_published_notices: number;
    placement_opportunities: number;
    placement_job_profiles: number;
    internship_opportunities: number;
    training_programs: number;
    infrastructure_notices: number;
    duty_assignments: number;
    total_companies: number;
  };
  recent_notices: {
    id: number;
    sr_no: string;
    subject: string;
    notice_type: string;
    status: string;
    date: string;
    published_at: string | null;
    updated_at: string;
    created_by__full_name?: string | null;
    created_by__email: string | null;
  }[];
  recent_syncs: SyncLogEntry[];
  filter_options: {
    academic_sessions: string[];
    batches: string[];
    departments: string[];
    categories: string[];
    statuses: string[];
  };
  last_synced_at: string;
}

export interface PlacementJobProfile {
  id: number;
  row_key: string;
  job_profile: string;
  employment_type: string;
  ctc_raw: string;
  ctc_min_lpa: string | null;
  ctc_max_lpa: string | null;
  ctc_avg_lpa: string | null;
  sort_order: number;
  is_active: boolean;
}

export interface InternshipRoleOffer {
  id: number;
  row_key: string;
  role_title: string;
  offer_type: string;
  stipend_raw: string;
  stipend_amount: string | null;
  is_paid: boolean | null;
  sort_order: number;
  is_active: boolean;
}

export interface InfrastructureItem {
  id: number;
  row_key: string;
  category_or_particulars: string;
  requirements: string;
  remarks: string;
  sort_order: number;
  is_active: boolean;
}

export interface DutyAssignment {
  id: number;
  row_key: string;
  faculty_user: string | null;
  faculty_email: string;
  faculty_name: string;
  employee_id: string;
  designation: string;
  department_name: string;
  assigned_responsibility: string;
  duty_date: string | null;
  start_time: string;
  end_time: string;
  assigned_date: string | null;
  sort_order: number;
  is_active: boolean;
}

export interface BaseRegisterRecord {
  id: number;
  notice: number;
  notice_subject: string;
  serial_number: string;
  academic_session: string;
  notice_date: string | null;
  published_at: string | null;
  status: string;
  source_version: number;
  created_by_email: string;
  created_by_name: string;
  last_synced_at: string;
  updated_at: string;
  has_pdf?: boolean;
  pdf_generated_at?: string | null;
  pdf_version?: number | null;
  extra_meta?: Record<string, unknown>;
  audit_history?: AuditEntry[];
}

export interface PlacementRecord extends BaseRegisterRecord {
  company: number | null;
  company_name: string;
  batch_labels: string[];
  department_labels: string[];
  degree_program: string;
  eligibility_criteria: string;
  min_cgpa: string | null;
  backlogs_allowed: boolean | null;
  skills: string[];
  skills_raw: string;
  job_location: string;
  selection_process: string;
  roles_responsibilities: string;
  registration_link: string;
  college_registration_link: string;
  registration_deadline: string | null;
  job_profiles: PlacementJobProfile[];
}

export interface InternshipRecord extends BaseRegisterRecord {
  company: number | null;
  company_name: string;
  batch_labels: string[];
  department_labels: string[];
  internship_domain: string;
  eligibility_criteria: string;
  skills: string[];
  duration: string;
  work_mode: string;
  job_location: string;
  start_date: string | null;
  registration_deadline: string | null;
  ppo_available: boolean | null;
  selection_process: string;
  registration_link: string;
  role_offers: InternshipRoleOffer[];
}

export interface TrainingRecord extends BaseRegisterRecord {
  program_name: string;
  training_category: string;
  batch_labels: string[];
  department_labels: string[];
  semester_label: string;
  training_domain: string;
  topics_covered: string[];
  trainer_organization: string;
  training_mode: string;
  venue_platform: string;
  start_date: string | null;
  end_date: string | null;
  schedule_time: string;
  target_participants: string;
  registration_deadline: string | null;
  company_registration_link: string;
  college_registration_link: string;
}

export interface InfrastructureRecord extends BaseRegisterRecord {
  notice_title: string;
  infra_category: string;
  department_code: string;
  location_venue: string;
  description: string;
  activity_date: string | null;
  start_time: string;
  end_time: string;
  responsible_person: string;
  target_users: string;
  instructions: string;
  items: InfrastructureItem[];
}

export interface DutyChartRecord extends BaseRegisterRecord {
  title: string;
  event_name: string;
  location: string;
  event_dates: string[];
  notes: string;
  copy_to: string[];
  assignments: DutyAssignment[];
}
