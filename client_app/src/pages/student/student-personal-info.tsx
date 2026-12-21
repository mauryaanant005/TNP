/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from "react";
import { api, getMediaUrl } from "@/lib/api";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import toast from "react-hot-toast";

export default function StudentDashboard() {
  interface Student {
    uid: string;
    department: string;
    batch: string;
    academic_year: string;
    gender: string;
    dob: string;
    contact: string;
    personal_email: string;
    cgpa?: number;
    attendance?: number;
    card: string;
    current_category: string;
    consent: string;
    is_dse_student: boolean;
    is_kt: boolean;
    is_blacklisted: boolean;
    resume_file?: string | null;
    academic_performance: { semester: string; performance: string | number }[];
    academic_attendance: { semester: string; attendance: number }[];
  }

  const [student, setStudent] = useState<Student | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDummy, setIsDummy] = useState<boolean>(false);
  const [uploadingResume, setUploadingResume] = useState<boolean>(false);
  const [removingResume, setRemovingResume] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const MAX_RESUME_BYTES = 10 * 1024 * 1024;
  const ALLOWED_EXTENSIONS = [".pdf", ".doc", ".docx"];

  useEffect(() => {
    api
      .get("/api/student/info", { withCredentials: true })
      .then((res) => {
        setStudent(res.data);
        setIsDummy(false);
      })
      .catch((err) => {
        if (err.response?.status === 404) {
          const DUMMY_STUDENT: Student = {
            uid: "DUMMY-2026-001",
            department: "Computer Engineering",
            batch: "2026",
            academic_year: "TE",
            gender: "Male",
            dob: "2004-01-01",
            contact: "9876543210",
            personal_email: "dummy.student@example.com",
            cgpa: 8.5,
            attendance: 85,
            card: "Green",
            current_category: "Open",
            consent: "Yes",
            is_dse_student: false,
            is_kt: false,
            is_blacklisted: false,
            academic_performance: [
              { semester: "Sem 1", performance: 8.2 },
              { semester: "Sem 2", performance: 8.4 },
              { semester: "Sem 3", performance: 8.6 },
              { semester: "Sem 4", performance: 8.8 },
            ],
            academic_attendance: [
              { semester: "Sem 1", attendance: 80 },
              { semester: "Sem 2", attendance: 82 },
              { semester: "Sem 3", attendance: 88 },
              { semester: "Sem 4", attendance: 90 },
            ],
          };
          setStudent(DUMMY_STUDENT);
          setIsDummy(true);
        } else {
          setError("Failed to load dashboard. Please try again later.");
        }
        console.error(err);
      });
  }, []);

  const handleResumeFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const lower = file.name.toLowerCase();
    if (!ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
      toast.error("Only PDF, DOC, or DOCX resume files are allowed.");
      e.target.value = "";
      return;
    }

    if (file.size > MAX_RESUME_BYTES) {
      toast.error("Resume file must be 10 MB or smaller.");
      e.target.value = "";
      return;
    }

    const body = new FormData();
    body.append("resume", file);

    setUploadingResume(true);
    try {
      const res = await api.post("/api/student/personal-resume/", body);
      setStudent((prev) =>
        prev ? { ...prev, resume_file: res.data?.resume_file || null } : prev
      );
      toast.success("Resume uploaded to Personal Info.");
    } catch (err: any) {
      toast.error(
        err?.response?.data?.error ||
          err?.response?.data?.detail ||
          "Failed to upload resume."
      );
    } finally {
      setUploadingResume(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleRemoveResume = async () => {
    setRemovingResume(true);
    try {
      await api.delete("/api/student/personal-resume/");
      setStudent((prev) => (prev ? { ...prev, resume_file: null } : prev));
      toast.success("Resume removed.");
    } catch (err: any) {
      toast.error(
        err?.response?.data?.error || "Failed to remove resume."
      );
    } finally {
      setRemovingResume(false);
    }
  };

  if (error) return <p className="p-6 text-red-500">{error}</p>;
  if (!student) return <p className="p-6">Loading your dashboard...</p>;

  return (
    <div className="space-y-5">
      <div className="border-b border-zinc-200 pb-4">
        <h1 className="text-xl font-semibold text-zinc-900">Personal Info</h1>
        <p className="text-sm text-zinc-500 mt-0.5">
          Your academic profile, saved resume, and placement eligibility attributes.
        </p>
      </div>
      {isDummy && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 px-4 py-3 rounded-lg text-sm" role="alert">
          <p className="font-semibold">Displaying Sample Data</p>
          <p>Your actual student profile has not been created yet. Showing fallback content for demonstration.</p>
        </div>
      )}

      {/* Profile Info */}
      <Card className="border border-zinc-200 shadow-none">
        <CardHeader className="border-b border-zinc-100 py-4">
          <CardTitle className="text-base font-semibold text-zinc-900">
            Profile Information
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 pt-4 text-sm">
          <p>
            <strong>UID:</strong> {student.uid}
          </p>
          <p>
            <strong>Department:</strong> {student.department}
          </p>
          <p>
            <strong>Batch:</strong> {student.batch}
          </p>
          <p>
            <strong>Academic Year:</strong> {student.academic_year}
          </p>
          <p>
            <strong>Gender:</strong> {student.gender}
          </p>
          <p>
            <strong>DOB:</strong> {student.dob}
          </p>
          <p>
            <strong>Email:</strong> {student.personal_email}
          </p>
          <p>
            <strong>CGPA:</strong> {student.cgpa?.toFixed(2) ?? "N/A"}
          </p>
          <p>
            <strong>Attendance:</strong> {student.attendance ?? "N/A"}%
          </p>
          <p>
            <strong>Card Type:</strong> {student.card}
          </p>
          <p>
            <strong>Category:</strong> {student.current_category}
          </p>
          <p>
            <strong>Consent:</strong> {student.consent}
          </p>
          <p>
            <strong>DSE Student:</strong>{" "}
            {student.is_dse_student ? "Yes" : "No"}
          </p>
          <p>
            <strong>KT:</strong> {student.is_kt ? "Yes" : "No"}
          </p>
          <p>
            <strong>Blacklisted:</strong>{" "}
            {student.is_blacklisted ? "Yes" : "No"}
          </p>
        </CardContent>
      </Card>

      <Separator className="my-4" />

      {/* Resume Upload */}
      <Card className="border border-zinc-200 shadow-none">
        <CardHeader className="border-b border-zinc-100 py-4">
          <CardTitle className="text-base font-semibold text-zinc-900">Resume</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 pt-4">
          {isDummy ? (
            <p className="text-sm text-muted-foreground">
              Resume upload will be available once your student profile is activated.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-md border border-zinc-200 bg-zinc-50/50">
                <div className="text-sm">
                  {student.resume_file ? (
                    <span>
                      Saved Resume:{" "}
                      <strong>
                        {decodeURIComponent(
                          student.resume_file.split("?")[0].split("/").pop() || "Resume"
                        )}
                      </strong>
                    </span>
                  ) : (
                    <span className="text-muted-foreground">
                      No resume uploaded yet. Upload once to auto-attach across internship drives.
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {student.resume_file && (
                    <>
                      <a
                        href={getMediaUrl(student.resume_file)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <Button type="button" variant="outline" size="sm">
                          View Resume
                        </Button>
                      </a>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={removingResume}
                        onClick={handleRemoveResume}
                      >
                        {removingResume ? "Removing..." : "Remove"}
                      </Button>
                    </>
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.doc,.docx"
                    onChange={handleResumeFileSelect}
                    className="hidden"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={uploadingResume}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {uploadingResume
                      ? "Uploading..."
                      : student.resume_file
                      ? "Replace Resume"
                      : "Upload Resume"}
                  </Button>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Accepted formats: PDF, DOC, DOCX. Maximum file size: 10 MB.
              </p>
            </>
          )}
        </CardContent>
      </Card>

      {/* Academic Performance */}
      <Card className="border border-zinc-200 shadow-none">
        <CardHeader className="border-b border-zinc-100 py-4">
          <CardTitle className="text-base font-semibold text-zinc-900">Academic Performance</CardTitle>
        </CardHeader>
        <CardContent className="pt-4">
          <ul className="list-disc ml-6 text-sm text-zinc-800 space-y-1">
            {student.academic_performance.map((item) => (
              <li key={item.semester}>
                {item.semester}: {item.performance}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card className="border border-zinc-200 shadow-none">
        <CardHeader className="border-b border-zinc-100 py-4">
          <CardTitle className="text-base font-semibold text-zinc-900">Academic Attendance</CardTitle>
        </CardHeader>
        <CardContent className="pt-4">
          <ul className="list-disc ml-6 text-sm text-zinc-800 space-y-1">
            {student.academic_attendance.map((item) => (
              <li key={item.semester}>
                {item.semester}: {item.attendance}%
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

    </div>
  );
}
