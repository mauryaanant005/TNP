import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useReactToPrint } from "react-to-print";
import { ArrowLeft, Printer } from "lucide-react";
import toast from "react-hot-toast";
import { apiFetch } from "@/lib/api";
import { getCookie } from "@/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import Notice, {
  NoticeData,
  NoticeTableRow,
} from "../placement_officer/components/notice";
import A4Preview from "../staff/components/A4Preview";
import { A4_PRINT_PAGE_STYLE } from "../staff/components/LiveInstitutionalPreview";

interface RawJobOffer {
  id?: number | string;
  role?: string;
  salary?: string | number;
  skills?: string;
}

interface RawNotice {
  sr_no?: string;
  to?: string;
  subject?: string;
  date?: string;
  intro?: string;
  about?: string;
  eligibility_criteria?: string;
  skill_required?: string;
  roles?: string;
  walk_in_interview?: string;
  company_registration_link?: string;
  note?: string;
  from_field?: string;
  from_designation?: string;
  location?: string;
  deadline?: string;
  table_data?: NoticeTableRow[];
}

interface CompanyPayload {
  id: number;
  name: string;
  batch: string;
  min_tenth_marks?: string | number;
  min_higher_secondary_marks?: string | number;
  min_cgpa?: string | number;
  accepted_kt?: boolean;
  domain?: string;
  departments?: string;
  is_aedp_or_pli?: boolean;
  is_aedp_or_ojt?: boolean;
  selected_departments?: string[];
  job_offers: RawJobOffer[];
  notice?: RawNotice;
}

function formatOfferSalary(raw?: string | number): string {
  const text = String(raw ?? "").replace(/,/g, "").trim();
  if (!text) return "As per company norms";
  const num = Number(text);
  if (!Number.isNaN(num) && /^\d+(?:\.\d+)?$/.test(text)) {
    if (num >= 10000) {
      const lpa = (num / 100000).toFixed(num % 100000 === 0 ? 1 : 2);
      return `₹${num.toLocaleString("en-IN")} (${lpa} LPA)`;
    }
    return `${num} LPA`;
  }
  if (/lpa|cr|crore|₹|rs|inr/i.test(text)) return text;
  return `${text} LPA`;
}

const NOT_INTERESTED_REASONS = [
  "Bond",
  "Salary",
  "Role not relevant",
  "Location constraint",
  "Higher studies / Other plans",
];

const PlacementRegistration = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const printRef = useRef<HTMLDivElement>(null);

  const [company, setCompany] = useState<CompanyPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [interest, setInterest] = useState<string>("");
  const [reason, setReason] = useState<string>("");
  const [selectedOfferRole, setSelectedOfferRole] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const handlePrint = useReactToPrint({
    contentRef: printRef,
    pageStyle: A4_PRINT_PAGE_STYLE,
    documentTitle: company ? `${company.name}_Placement_Notice` : "Placement_Notice",
  });

  useEffect(() => {
    let cancelled = false;
    const fetchCompanyData = async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const response = await apiFetch(`/api/staff/placement/company/${id}/`, {
          method: "GET",
          credentials: "include",
          headers: { Accept: "application/json" },
        });
        if (!response.ok) {
          throw new Error(
            response.status === 404
              ? "This placement drive could not be found."
              : "Failed to load placement drive details."
          );
        }
        const payload = (await response.json()) as CompanyPayload;
        if (cancelled) return;
        const cleanOffers = (payload.job_offers || []).filter(
          (o) =>
            String(o.role || "").trim() ||
            String(o.salary ?? "").trim() ||
            String(o.skills || "").trim()
        );
        setCompany({ ...payload, job_offers: cleanOffers });
        if (cleanOffers.length === 1 && cleanOffers[0].role?.trim()) {
          setSelectedOfferRole(cleanOffers[0].role.trim());
        }
      } catch (error: unknown) {
        if (!cancelled) {
          const msg =
            error instanceof Error
              ? error.message
              : "Failed to load placement drive details.";
          setLoadError(msg);
          toast.error(msg);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    if (id) fetchCompanyData();
    return () => {
      cancelled = true;
    };
  }, [id]);

  const validOffers = useMemo(
    () =>
      (company?.job_offers || []).filter(
        (o) => String(o.role || "").trim() || String(o.salary ?? "").trim()
      ),
    [company]
  );

  const officialNoticeData: NoticeData = useMemo(() => {
    if (!company) return {};
    const n = company.notice || {};
    const offerType = company.is_aedp_or_pli
      ? "PLI"
      : company.is_aedp_or_ojt
      ? "OJT"
      : "Regular";

    const deptList =
      (company.departments || "").toLowerCase() === "all" ||
      !company.selected_departments?.length
        ? `All Eligible Departments (${company.batch || ""} Batch)`
        : `Branches: ${company.selected_departments.join(", ")} (${
            company.batch || ""
          } Batch)`;

    const eligibilityParts = [deptList];
    const min10 = String(company.min_tenth_marks ?? "").trim();
    const min12 = String(company.min_higher_secondary_marks ?? "").trim();
    const minCgpa = String(company.min_cgpa ?? "").trim();
    if (min10 && Number(min10) > 0) eligibilityParts.push(`10th: ${min10}%+`);
    if (min12 && Number(min12) > 0)
      eligibilityParts.push(`12th / Diploma: ${min12}%+`);
    if (minCgpa && Number(minCgpa) > 0)
      eligibilityParts.push(`Min CGPA: ${minCgpa}`);
    eligibilityParts.push(
      company.accepted_kt ? "Active KT Allowed" : "No Live / Active Backlogs"
    );

    const derivedSkills = (company.job_offers || [])
      .map((o) => String(o.skills || "").trim())
      .filter(Boolean)
      .join(", ");

    const tableData: NoticeTableRow[] =
      validOffers.length > 0
        ? validOffers.map((o) => ({
            type: offerType,
            salary: formatOfferSalary(o.salary),
            position: String(o.role || "").trim() || "Not specified",
          }))
        : n.table_data && n.table_data.length > 0
        ? n.table_data
        : [
            {
              type: offerType,
              salary: "As per company norms",
              position: "Graduate Trainee",
            },
          ];

    return {
      srNo:
        n.sr_no ||
        `TCET/T&P/OFF/${new Date().getFullYear()}/PL-${String(company.id).padStart(3, "0")}`,
      to:
        n.to ||
        `All Concerned Students of ${company.batch || "Current"} Batch`,
      subject:
        n.subject || `Campus Recruitment Drive - ${company.name}`,
      date: n.date || new Date().toISOString().split("T")[0],
      intro:
        n.intro ||
        `All eligible and interested students of ${
          company.batch || ""
        } batch are hereby informed that ${
          company.name
        } is conducting a campus recruitment drive.`,
      eligibility_criteria:
        n.eligibility_criteria?.trim() || eligibilityParts.join("\n"),
      about: n.about || "",
      skill_required: n.skill_required?.trim() || derivedSkills,
      Walk_in_interview: n.walk_in_interview || "",
      Company_registration_link: n.company_registration_link || "",
      Company_registration_Link: n.company_registration_link || "",
      Note: n.note || "",
      From: n.from_field || "Dr. Zahir Aalam",
      From_designation: n.from_designation || "Dean (TP&IL)",
      location: n.location || "",
      deadline: n.deadline || "",
      tableData,
    } as NoticeData;
  }, [company, validOffers]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!interest) {
      toast.error("Please select whether you are interested.");
      return;
    }
    if (interest === "no" && !reason) {
      toast.error("Please select a reason.");
      return;
    }
    if (interest === "yes" && validOffers.length > 0 && !selectedOfferRole) {
      toast.error("Please select an offer to apply for.");
      return;
    }

    setSubmitting(true);
    try {
      const matchedOffer = validOffers.find(
        (o) => String(o.role || "").trim() === selectedOfferRole
      );
      const res = await apiFetch(`/api/student/company/register`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": getCookie("csrftoken") || "",
        },
        credentials: "include",
        body: JSON.stringify({
          company_id: id,
          interest,
          reason: interest === "no" ? reason : "",
          offer_role: interest === "yes" ? selectedOfferRole : "",
          offer_id: interest === "yes" ? matchedOffer?.id : undefined,
        }),
      });

      const responseData = await res.json().catch(() => ({}));
      if (res.ok) {
        toast.success(
          responseData?.message || "Response recorded successfully."
        );
        navigate("/student/placement-card");
      } else {
        const msg =
          responseData?.message ||
          responseData?.error ||
          responseData?.detail ||
          "Failed to record response.";
        setSubmitError(msg);
        toast.error(msg);
      }
    } catch {
      const msg = "Network error while submitting your response.";
      setSubmitError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="py-16 text-center text-sm text-zinc-500">
        Loading placement drive details...
      </div>
    );
  }

  if (loadError || !company) {
    return (
      <div className="space-y-4">
        <Button
          variant="outline"
          size="sm"
          onClick={() => navigate("/notifications")}
          className="gap-1.5 border-zinc-200"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </Button>
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {loadError || "Placement drive not found."}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4">
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate("/notifications")}
            className="gap-1.5 border-zinc-200 text-zinc-800"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </Button>
          <div>
            <h1 className="text-lg font-semibold text-zinc-900">
              {company.name}
            </h1>
            <p className="text-xs text-zinc-500">
              Batch {company.batch} · Official Placement Notice &amp; Registration
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => handlePrint()}
          className="gap-1.5 border-zinc-200 text-zinc-800"
        >
          <Printer className="h-4 w-4" />
          Print Notice
        </Button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <Card className="xl:col-span-7 border border-zinc-200 shadow-none">
          <CardHeader className="border-b border-zinc-200 py-3.5 px-5">
            <CardTitle className="text-sm font-semibold text-zinc-900">
              Official Company Notice
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 bg-zinc-50/70">
            <A4Preview>
              <Notice ref={printRef} formData={officialNoticeData} isPlacement />
            </A4Preview>
          </CardContent>
        </Card>

        <Card className="xl:col-span-5 border border-zinc-200 shadow-none">
          <CardHeader className="border-b border-zinc-200 py-3.5 px-5">
            <CardTitle className="text-sm font-semibold text-zinc-900">
              Placement Registration
            </CardTitle>
          </CardHeader>
          <CardContent className="p-5">
            <form onSubmit={handleSubmit} className="space-y-4">
              {submitError && (
                <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {submitError}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-zinc-800">
                  Are you interested in applying?
                </label>
                <Select onValueChange={(v) => { setInterest(v); setSubmitError(null); }} value={interest}>
                  <SelectTrigger className="w-full border-zinc-200 text-zinc-900">
                    <SelectValue placeholder="Select your interest" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="yes">Yes, I am interested</SelectItem>
                    <SelectItem value="no">No, I am not interested</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {interest === "no" && (
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-zinc-800">
                    Reason for declining
                  </label>
                  <Select onValueChange={setReason} value={reason}>
                    <SelectTrigger className="w-full border-zinc-200 text-zinc-900">
                      <SelectValue placeholder="Select reason" />
                    </SelectTrigger>
                    <SelectContent>
                      {NOT_INTERESTED_REASONS.map((r) => (
                        <SelectItem key={r} value={r}>
                          {r}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {interest === "yes" && (
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-zinc-800">
                    Offer / Role
                  </label>
                  {validOffers.length > 0 ? (
                    <Select
                      onValueChange={setSelectedOfferRole}
                      value={selectedOfferRole}
                    >
                      <SelectTrigger className="w-full border-zinc-200 text-zinc-900">
                        <SelectValue placeholder="Select an offer" />
                      </SelectTrigger>
                      <SelectContent>
                        {validOffers.map((offer, idx) => {
                          const roleLabel =
                            String(offer.role || "").trim() || `Role ${idx + 1}`;
                          return (
                            <SelectItem key={idx} value={roleLabel}>
                              {roleLabel} — {formatOfferSalary(offer.salary)}
                            </SelectItem>
                          );
                        })}
                      </SelectContent>
                    </Select>
                  ) : (
                    <div className="rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-600">
                      Specific role and package details are not listed yet. You can still submit your interest for this drive.
                    </div>
                  )}
                </div>
              )}

              <Button
                type="submit"
                disabled={submitting}
                className="w-full bg-[#153f74] hover:bg-[#10325d] text-white font-medium"
              >
                {submitting
                  ? "Submitting..."
                  : interest === "no"
                  ? "Submit Response"
                  : "Submit Application"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default PlacementRegistration;
