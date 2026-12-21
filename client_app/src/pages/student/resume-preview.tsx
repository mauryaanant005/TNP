import { apiFetch } from "@/lib/api";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState, useRef } from "react";
import { useNavigate, useLocation } from "react-router";
import { ArrowLeft, PrinterIcon } from "lucide-react";
import { useReactToPrint } from "react-to-print";
import { Button } from "@/components/ui/button";
import { getCookie } from "../../utils";
import { ResumeData } from "./types";
import ResumeDisplay from "./components/resume/ResumeDisplay";

const ResumePreview = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const stateResumeData = location.state?.resumeData as ResumeData | undefined;

  const [resumeData, setResume] = useState<ResumeData | null>(stateResumeData || null);
  const [loading, setLoading] = useState(!stateResumeData);
  const componentRef = useRef<HTMLDivElement>(null);

  const handlePrint = useReactToPrint({
    contentRef: componentRef,
  });

  useEffect(() => {
    if (stateResumeData) {
      return;
    }

    // Fetch resume data from API
    const fetchResume = async () => {
      try {
        const res = await apiFetch("/api/student/resume/", {
          method: "GET",
          credentials: "include",
          headers: {
            "X-CSRFToken": getCookie("csrftoken") || "",
          },
        });

        if (res.ok) {
          const data = await res.json();

          // Make sure optional fields exist
          const safeData: ResumeData = {
            ...data,
            profile_image: data.profile_image || "",
            activitiesAndAchievements: data.activitiesAndAchievements || [],
          };

          setResume(safeData);
          (safeData as any).isDummy = false;
        } else {
          setResume(null);
        }
      } catch (error) {
        console.error(error);
        setResume(null);
      } finally {
        setLoading(false);
      }
    };

    fetchResume();
  }, [stateResumeData]);

  if (loading) {
    return (
      <div className="py-16 text-center text-sm text-zinc-500">
        Loading resume preview...
      </div>
    );
  }

  if (!resumeData) {
    return (
      <div className="py-12 text-center space-y-3">
        <p className="text-sm font-medium text-zinc-800">No saved resume found</p>
        <p className="text-xs text-zinc-500">
          Build and save your resume first to preview or download it as PDF.
        </p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => navigate("/student/resume")}
          className="border-zinc-200"
        >
          Go to Resume Builder
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4">
        <Button
          variant="outline"
          size="sm"
          onClick={() => navigate("/student/resume")}
          className="gap-1.5 border-zinc-200 text-zinc-800"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Editor
        </Button>
        <Button
          onClick={() => handlePrint()}
          size="sm"
          className="gap-1.5 bg-[#153f74] hover:bg-[#10325d] text-white"
        >
          <PrinterIcon className="h-4 w-4" />
          Download PDF
        </Button>
      </div>

      <div className="max-w-3xl mx-auto border border-zinc-200 rounded-lg p-4 bg-white overflow-x-auto">
        <div ref={componentRef}>
          <ResumeDisplay resumeData={resumeData} />
        </div>
      </div>
    </div>
  );
};

export default ResumePreview;
