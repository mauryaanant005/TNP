/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useState } from "react";
import { useNavigate, useParams, Link } from "react-router";
import { Card, CardContent, CardTitle, CardHeader } from "@/components/ui/card";
import {
  SelectItem,
  SelectContent,
  Select,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { api, apiFetch, getMediaUrl } from "@/lib/api";
import { getCookie } from "@/utils";
import toast from "react-hot-toast";
import { ArrowLeft } from "lucide-react";

interface Company {
  id?: string;
  name: string;
  min_tenth_marks: number;
  min_higher_secondary_marks: number;
  min_cgpa: number;
  min_attendance: number;
  is_kt: boolean;
  is_backLog?: boolean;
  is_backlog?: boolean;
  domain: string;
  departments?: string;
  Departments?: string;
  batch: string;
}

interface Offer {
  id: string;
  type: string;
  stipend: number;
  position: string;
}

interface StudentProfileSummary {
  uid?: string;
  department?: string;
  batch?: string;
  contact?: string;
  personal_email?: string;
  cgpa?: number | null;
  attendance?: number | null;
  tenth_grade?: number;
  higher_secondary_grade?: number;
  resume_file?: string | null;
  user?: {
    full_name?: string;
    email?: string;
  };
}

export type CompanyData = {
  company: Company;
  offers: Offer[];
};

interface InternshipRegistrationProps {
  previewMode?: boolean;
}

const InternshipRegistration = ({ previewMode = false }: InternshipRegistrationProps) => {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<CompanyData | null>(null);
  const [studentProfile, setStudentProfile] = useState<StudentProfileSummary | null>(null);
  const [selectedOffer, setSelectedOffer] = useState<string>("");
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      try {
        const companyReq = api.get<CompanyData>(`/api/internship/company/${id}`);
        const studentReq = previewMode
          ? Promise.resolve(null)
          : api.get<StudentProfileSummary>("/api/student/info/").catch(() => null);

        const [companyRes, studentRes] = await Promise.all([companyReq, studentReq]);
        const companyData = companyRes.data;
        setData(companyData);
        if (companyData.offers && companyData.offers.length > 0) {
          setSelectedOffer(companyData.offers[0].id);
        }
        if (studentRes && studentRes.data) {
          setStudentProfile(studentRes.data);
        }
      } catch (error: any) {
        console.error(error);
        toast.error("Company details could not be loaded.");
        setData(null);
      } finally {
        setLoading(false);
      }
    };
    if (id) {
      fetchData();
    }
  }, [id, previewMode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (previewMode) {
      toast("Preview mode — eligible students receive this form via notification.");
      return;
    }

    if (!selectedOffer) {
      toast.error("Please select an available internship position.");
      return;
    }

    if (!confirmed) {
      toast.error("Please confirm that you satisfy the eligibility requirements.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch(`/api/internship/job_application/create/${id}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": getCookie("csrftoken") || "",
        },
        credentials: "include",
        body: JSON.stringify({ offer_id: selectedOffer }),
      });

      if (res.status === 401 || res.status === 403) {
        toast.error("You are not eligible for this offer based on department/batch rules.");
      } else if (res.ok) {
        toast.success(`Application submitted successfully for ${data?.company.name}!`);
        navigate("/student/internships");
      } else {
        const errJson = await res.json().catch(() => ({}));
        toast.error(errJson.error || "Failed to submit application. Please try again.");
      }
    } catch (err: any) {
      console.error(err);
      toast.error(err.message || "Something went wrong.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto p-8 text-center bg-white rounded-lg border border-zinc-200 mt-6">
        <p className="text-sm font-medium text-zinc-600">Loading internship drive details...</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="p-8 text-center bg-white rounded-lg border border-zinc-200 max-w-2xl mx-auto mt-6">
        <p className="text-base font-semibold text-zinc-900">Drive not found or inactive.</p>
        <Link to={previewMode ? "/staff/internship/register" : "/student"}>
          <Button variant="outline" className="mt-4 gap-2">
            <ArrowLeft className="h-4 w-4" />
            {previewMode ? "Back to Internship Drives" : "Back to Dashboard"}
          </Button>
        </Link>
      </div>
    );
  }

  const { company, offers } = data;
  const deptString = company.departments || company.Departments || "";
  const deptList = deptString
    ? deptString.split(",").map((d) => d.trim()).filter(Boolean)
    : [];
  const backlogsAllowed = Boolean(company.is_backlog ?? company.is_backLog);

  return (
    <div
      className={
        previewMode
          ? "max-w-6xl mx-auto p-4 md:p-6 my-4 bg-white rounded-lg border border-zinc-200 space-y-6"
          : "max-w-6xl mx-auto p-4 md:p-6 space-y-6"
      }
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between flex-wrap gap-2">
        <Link to={previewMode ? "/staff/internship/register" : "/student/internships"}>
          <Button variant="outline" size="sm" className="gap-1.5">
            <ArrowLeft className="h-4 w-4" />
            {previewMode ? "Back to Internship Drives" : "Back"}
          </Button>
        </Link>
        <div className="flex items-center gap-2">
          {previewMode && (
            <Badge variant="outline" className="px-3 py-1 font-medium text-zinc-700">
              Staff Preview
            </Badge>
          )}
          <Badge variant="outline" className="px-3 py-1 font-medium text-zinc-800">
            Batch {company.batch || "All"}
          </Badge>
        </div>
      </div>

      {/* Company Header */}
      <Card className="border-zinc-200 shadow-none">
        <CardContent className="p-5 md:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-2xl font-bold text-zinc-900">{company.name}</h1>
              <Badge variant="outline" className="font-medium text-xs text-zinc-700">
                {company.domain?.toUpperCase() || "CORE"}
              </Badge>
            </div>
            <p className="text-sm text-zinc-600">Corporate Internship Drive</p>
          </div>
          <div className="text-sm font-medium text-zinc-700 border border-zinc-200 rounded-md px-3 py-1.5 bg-zinc-50 w-fit">
            {offers.length} {offers.length === 1 ? "Position Open" : "Positions Open"}
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Columns: Eligibility + Auto-Filled Applicant Profile */}
        <div className="lg:col-span-2 space-y-6">
          <Card className="border-zinc-200 shadow-none">
            <CardHeader className="pb-3 border-b border-zinc-100">
              <CardTitle className="text-base font-bold text-zinc-900">
                Eligibility Requirements
              </CardTitle>
            </CardHeader>
            <CardContent className="p-5 space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-md border border-zinc-200 bg-zinc-50/50 text-center">
                  <p className="text-xs font-medium text-zinc-500">Min CGPA</p>
                  <p className="text-lg font-bold text-zinc-900 mt-0.5">{company.min_cgpa ?? "0"}</p>
                </div>
                <div className="p-3 rounded-md border border-zinc-200 bg-zinc-50/50 text-center">
                  <p className="text-xs font-medium text-zinc-500">Attendance</p>
                  <p className="text-lg font-bold text-zinc-900 mt-0.5">{company.min_attendance ?? 0}%</p>
                </div>
                <div className="p-3 rounded-md border border-zinc-200 bg-zinc-50/50 text-center">
                  <p className="text-xs font-medium text-zinc-500">10th Grade</p>
                  <p className="text-lg font-bold text-zinc-900 mt-0.5">{company.min_tenth_marks ?? 0}%</p>
                </div>
                <div className="p-3 rounded-md border border-zinc-200 bg-zinc-50/50 text-center">
                  <p className="text-xs font-medium text-zinc-500">12th / Diploma</p>
                  <p className="text-lg font-bold text-zinc-900 mt-0.5">{company.min_higher_secondary_marks ?? 0}%</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div className="flex items-center justify-between p-3 rounded-md border border-zinc-200">
                  <span className="text-zinc-700 font-medium">Live KT Allowed</span>
                  <span className="font-semibold text-zinc-900">
                    {company.is_kt ? "Yes" : "No"}
                  </span>
                </div>
                <div className="flex items-center justify-between p-3 rounded-md border border-zinc-200">
                  <span className="text-zinc-700 font-medium">Backlogs Allowed</span>
                  <span className="font-semibold text-zinc-900">
                    {backlogsAllowed ? "Yes" : "No"}
                  </span>
                </div>
              </div>

              <div className="pt-2 border-t border-zinc-100">
                <p className="text-xs font-semibold text-zinc-600 uppercase mb-2">
                  Eligible Departments
                </p>
                <div className="flex flex-wrap gap-2">
                  {deptList.length > 0 && deptString.toLowerCase() !== "all" ? (
                    deptList.map((d) => (
                      <Badge key={d} variant="outline" className="font-medium text-zinc-800">
                        {d}
                      </Badge>
                    ))
                  ) : (
                    <Badge variant="outline" className="font-medium text-zinc-800">
                      All Departments
                    </Badge>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Auto-filled Student Profile (visible for students) */}
          {!previewMode && (
            <Card className="border-zinc-200 shadow-none">
              <CardHeader className="pb-3 border-b border-zinc-100">
                <CardTitle className="text-base font-bold text-zinc-900">
                  Your Applicant Details (Auto-filled from Personal Info)
                </CardTitle>
              </CardHeader>
              <CardContent className="p-5 space-y-4 text-sm">
                {studentProfile ? (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="p-2.5 rounded-md border border-zinc-200 bg-zinc-50/40">
                        <span className="text-xs text-zinc-500 block">Full Name</span>
                        <span className="font-semibold text-zinc-900">
                          {studentProfile.user?.full_name || "N/A"}
                        </span>
                      </div>
                      <div className="p-2.5 rounded-md border border-zinc-200 bg-zinc-50/40">
                        <span className="text-xs text-zinc-500 block">UID</span>
                        <span className="font-semibold text-zinc-900">
                          {studentProfile.uid || "N/A"}
                        </span>
                      </div>
                      <div className="p-2.5 rounded-md border border-zinc-200 bg-zinc-50/40">
                        <span className="text-xs text-zinc-500 block">Department &amp; Batch</span>
                        <span className="font-semibold text-zinc-900">
                          {studentProfile.department || "N/A"} ({studentProfile.batch || "N/A"})
                        </span>
                      </div>
                      <div className="p-2.5 rounded-md border border-zinc-200 bg-zinc-50/40">
                        <span className="text-xs text-zinc-500 block">Email / Contact</span>
                        <span className="font-semibold text-zinc-900">
                          {studentProfile.personal_email || studentProfile.user?.email || "N/A"}
                          {studentProfile.contact ? ` · ${studentProfile.contact}` : ""}
                        </span>
                      </div>
                      <div className="p-2.5 rounded-md border border-zinc-200 bg-zinc-50/40">
                        <span className="text-xs text-zinc-500 block">CGPA / Attendance</span>
                        <span className="font-semibold text-zinc-900">
                          {studentProfile.cgpa ?? "N/A"} CGPA · {studentProfile.attendance ?? "N/A"}%
                        </span>
                      </div>
                      <div className="p-2.5 rounded-md border border-zinc-200 bg-zinc-50/40">
                        <span className="text-xs text-zinc-500 block">10th / 12th Marks</span>
                        <span className="font-semibold text-zinc-900">
                          {studentProfile.tenth_grade ?? "N/A"}% / {studentProfile.higher_secondary_grade ?? "N/A"}%
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-md border border-zinc-200 bg-zinc-50">
                      <div>
                        <span className="text-xs text-zinc-500 block">Resume from Personal Info</span>
                        {studentProfile.resume_file ? (
                          <span className="font-semibold text-zinc-900">
                            {decodeURIComponent(
                              studentProfile.resume_file.split("?")[0].split("/").pop() || "Resume Attached"
                            )}
                          </span>
                        ) : (
                          <span className="text-zinc-600">
                            No resume uploaded yet. Upload once in Personal Info (max 10 MB).
                          </span>
                        )}
                      </div>
                      {studentProfile.resume_file ? (
                        <a
                          href={getMediaUrl(studentProfile.resume_file)}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <Button type="button" variant="outline" size="sm">
                            View Resume
                          </Button>
                        </a>
                      ) : (
                        <Link to="/student">
                          <Button type="button" variant="outline" size="sm">
                            Upload in Personal Info
                          </Button>
                        </Link>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="text-zinc-600">
                    Unable to fetch student profile details. Check Personal Info if needed.
                  </p>
                )}
              </CardContent>
            </Card>
          )}
        </div>

        {/* Right Column: Role Selection & Submit */}
        <div>
          <Card className="border-zinc-200 shadow-none">
            <CardHeader className="pb-3 border-b border-zinc-100">
              <CardTitle className="text-base font-bold text-zinc-900">
                Apply for Drive
              </CardTitle>
            </CardHeader>
            <CardContent className="p-5">
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium text-zinc-800 block">
                    Select Role
                  </label>
                  <Select value={selectedOffer} onValueChange={setSelectedOffer}>
                    <SelectTrigger className="w-full h-10">
                      <SelectValue placeholder="Choose role..." />
                    </SelectTrigger>
                    <SelectContent>
                      {offers.length === 0 ? (
                        <SelectItem value="none" disabled>
                          No offers available
                        </SelectItem>
                      ) : (
                        offers.map((offer) => (
                          <SelectItem key={offer.id} value={offer.id}>
                            {offer.position} — ₹{offer.stipend?.toLocaleString() || 0}/mo
                          </SelectItem>
                        ))
                      )}
                    </SelectContent>
                  </Select>
                </div>

                {selectedOffer && (
                  <div className="p-3 rounded-md border border-zinc-200 bg-zinc-50 space-y-1 text-xs">
                    {(() => {
                      const cur = offers.find((o) => o.id === selectedOffer);
                      if (!cur) return null;
                      return (
                        <>
                          <div className="flex justify-between">
                            <span className="text-zinc-500">Position:</span>
                            <span className="font-semibold text-zinc-900">{cur.position}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-zinc-500">Stipend:</span>
                            <span className="font-semibold text-zinc-900">
                              ₹{cur.stipend?.toLocaleString() || 0} / month
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-zinc-500">Type:</span>
                            <span className="font-semibold text-zinc-900">{cur.type || "Internship"}</span>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                )}

                <div className="flex items-start space-x-2 pt-1">
                  <Checkbox
                    id="confirmEligibility"
                    checked={confirmed}
                    onCheckedChange={(c) => setConfirmed(!!c)}
                    className="mt-0.5"
                    disabled={previewMode}
                  />
                  <label
                    htmlFor="confirmEligibility"
                    className="text-xs leading-relaxed text-zinc-600 cursor-pointer select-none"
                  >
                    I confirm my details and saved Personal Info resume are accurate for this drive.
                  </label>
                </div>

                <Button
                  type="submit"
                  variant="outline"
                  disabled={previewMode || submitting || offers.length === 0}
                  className="w-full"
                >
                  {previewMode
                    ? "Preview Only (Students Apply via Notification)"
                    : submitting
                    ? "Submitting..."
                    : "Submit Application"}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
};

export default InternshipRegistration;
