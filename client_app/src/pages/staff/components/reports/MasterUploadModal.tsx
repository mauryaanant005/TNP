import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Database,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  Upload,
  X,
  AlertTriangle,
} from "lucide-react";
import toast from "react-hot-toast";
import { apiFetch } from "@/lib/api";
import { SERVER_URL } from "@/constant";
import { getCookie } from "@/utils";

export interface DepartmentOption {
  code: string;
  name: string;
}

export interface GeneratedCohortSummary {
  report_id: number;
  batch: string;
  program: string;
  admitted: number;
  interested: number;
  eligible: number;
  students_placed: number;
  total_offers: number;
  companies_visited: number;
  placement_pct: number;
  avg_salary_lpa: number | null;
}

interface MasterUploadModalProps {
  open: boolean;
  onClose: () => void;
  departments: DepartmentOption[];
  batches: string[];
  currentBatch: string;
  currentProgram: string;
  onSuccessSelectReport: (batch: string, program: string) => void;
}

const MAX_FILE_BYTES = 500 * 1024 * 1024; // 500 MB
const CHUNK_SIZE = 4 * 1024 * 1024; // 4 MB chunks stay well under CDN/proxy caps
const PARALLEL_WORKERS = 4;
const ALLOWED_EXT_RE = /\.(xlsx|xlsm|xls|csv|tsv)$/i;

type ModalMode = "file" | "portal_db";

export const MasterUploadModal: React.FC<MasterUploadModalProps> = ({
  open,
  onClose,
  departments,
  batches,
  currentBatch,
  currentProgram,
  onSuccessSelectReport,
}) => {
  const [mode, setMode] = useState<ModalMode>("file");
  const [file, setFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const [targetBatch, setTargetBatch] = useState(currentBatch || "2027");
  const [targetProgram, setTargetProgram] = useState("AUTO");
  const [dbBatch, setDbBatch] = useState(currentBatch || "2027");
  const [dbProgram, setDbProgram] = useState(currentProgram || "MCA");
  const [importMode, setImportMode] = useState<"replace" | "merge">("replace");

  const [phase, setPhase] = useState<
    "idle" | "uploading" | "processing" | "completed" | "error"
  >("idle");
  const [progressPct, setProgressPct] = useState(0);
  const [statusMessage, setStatusMessage] = useState("");
  const [uploadStats, setUploadStats] = useState<{
    uploadedMb: string;
    totalMb: string;
    speedMbps: string;
    doneChunks: number;
    totalChunks: number;
  } | null>(null);
  const [generatedCohorts, setGeneratedCohorts] = useState<GeneratedCohortSummary[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [errorDetail, setErrorDetail] = useState("");

  const fileInputRef = useRef<HTMLInputElement>(null);
  const activeJobIdRef = useRef<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (open) {
      setTargetBatch(currentBatch || "2027");
      setDbBatch(currentBatch || "2027");
      setDbProgram(currentProgram || "MCA");
    } else {
      if (pollTimerRef.current) {
        window.clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    }
  }, [open, currentBatch, currentProgram]);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) window.clearTimeout(pollTimerRef.current);
      abortControllerRef.current?.abort();
    };
  }, []);

  if (!open) return null;

  const resetJobState = () => {
    setPhase("idle");
    setProgressPct(0);
    setStatusMessage("");
    setUploadStats(null);
    setGeneratedCohorts([]);
    setWarnings([]);
    setErrorDetail("");
    activeJobIdRef.current = null;
  };

  const handleSelectFile = (candidate: File | null) => {
    if (!candidate) return;
    if (!ALLOWED_EXT_RE.test(candidate.name)) {
      toast.error("Please select an .xlsx, .xlsm, .xls, .csv, or .tsv master database file.");
      return;
    }
    if (candidate.size <= 0) {
      toast.error("Selected file is empty.");
      return;
    }
    if (candidate.size > MAX_FILE_BYTES) {
      toast.error("File exceeds the 500 MB maximum limit.");
      return;
    }
    resetJobState();
    setFile(candidate);
  };

  const handleCancelUpload = async () => {
    abortControllerRef.current?.abort();
    if (pollTimerRef.current) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    const jobId = activeJobIdRef.current;
    if (jobId) {
      try {
        await apiFetch(`/api/reports/master-upload/${jobId}/cancel/`, {
          method: "POST",
          headers: {
            "X-CSRFToken": getCookie("csrftoken") || "",
          },
        });
      } catch {
        // Ignore cancel cleanup failures
      }
    }
    resetJobState();
    toast("Upload cancelled.");
  };

  const pollJobStatus = async (jobId: string) => {
    try {
      const res = await apiFetch(`/api/reports/master-upload/${jobId}/status/`);
      if (!res.ok) {
        throw new Error(`Status check failed (HTTP ${res.status})`);
      }
      const data = await res.json();
      setProgressPct(typeof data.progress_pct === "number" ? data.progress_pct : 50);
      setStatusMessage(data.progress_message || "Parsing records & computing statistics...");

      if (data.status === "COMPLETED") {
        setPhase("completed");
        setProgressPct(100);
        const cohorts: GeneratedCohortSummary[] =
          data.summary?.departments_generated || [];
        setGeneratedCohorts(cohorts);
        setWarnings(data.summary?.warnings || []);
        toast.success(
          `Generated ${cohorts.length} department report(s) successfully.`
        );
        return;
      }

      if (data.status === "FAILED") {
        setPhase("error");
        setErrorDetail(data.error_message || "Master database processing failed.");
        return;
      }

      pollTimerRef.current = window.setTimeout(() => {
        void pollJobStatus(jobId);
      }, 750);
    } catch (err) {
      setPhase("error");
      setErrorDetail(
        err instanceof Error ? err.message : "Failed while monitoring processing."
      );
    }
  };

  const handleStartFileUpload = async () => {
    if (!file) {
      toast.error("Select a master database file first.");
      return;
    }

    const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE));
    const csrfToken = getCookie("csrftoken") || "";
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setPhase("uploading");
    setProgressPct(1);
    setStatusMessage("Initializing chunked upload session...");
    setErrorDetail("");
    setGeneratedCohorts([]);
    setWarnings([]);

    try {
      const initRes = await apiFetch("/api/reports/master-upload/init/", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": csrfToken,
        },
        body: JSON.stringify({
          file_name: file.name,
          file_size: file.size,
          total_chunks: totalChunks,
          target_batch: targetBatch.trim(),
          target_program: targetProgram,
          import_mode: importMode,
        }),
        signal: controller.signal,
      });

      if (!initRes.ok) {
        const errBody = await initRes.json().catch(() => ({}));
        throw new Error(errBody.detail || `Init failed (HTTP ${initRes.status})`);
      }

      const initData = await initRes.json();
      const jobId: string = initData.id;
      activeJobIdRef.current = jobId;

      const startTime = performance.now();
      let nextChunkIndex = 0;
      let bytesSent = 0;
      let chunksCompleted = 0;
      const totalMb = (file.size / (1024 * 1024)).toFixed(1);

      const uploadOneChunk = async (idx: number) => {
        const start = idx * CHUNK_SIZE;
        const end = Math.min(file.size, start + CHUNK_SIZE);
        const slice = file.slice(start, end);

        let attempts = 0;
        while (attempts < 3) {
          attempts += 1;
          const form = new FormData();
          form.append("chunk", slice, `part_${idx}.bin`);

          const res = await fetch(
            `${SERVER_URL}/api/reports/master-upload/${jobId}/chunk/${idx}/`,
            {
              method: "POST",
              credentials: "include",
              headers: {
                "X-CSRFToken": getCookie("csrftoken") || "",
              },
              body: form,
              signal: controller.signal,
            }
          );

          if (res.ok) {
            bytesSent += end - start;
            chunksCompleted += 1;
            const elapsedSec = Math.max(0.1, (performance.now() - startTime) / 1000);
            const speedMb = bytesSent / (1024 * 1024) / elapsedSec;
            const uploadPct = Math.min(95, Math.round((bytesSent / file.size) * 90));
            setProgressPct(uploadPct);
            setStatusMessage(
              `Uploading chunk ${chunksCompleted} of ${totalChunks}...`
            );
            setUploadStats({
              uploadedMb: (bytesSent / (1024 * 1024)).toFixed(1),
              totalMb,
              speedMbps: speedMb.toFixed(1),
              doneChunks: chunksCompleted,
              totalChunks,
            });
            return;
          }

          if (attempts >= 3) {
            const errJson = await res.json().catch(() => ({}));
            throw new Error(
              errJson.detail || `Chunk ${idx} upload failed (HTTP ${res.status})`
            );
          }
        }
      };

      const workerCount = Math.min(PARALLEL_WORKERS, totalChunks);
      const workers = Array.from({ length: workerCount }, async () => {
        while (true) {
          const idx = nextChunkIndex;
          nextChunkIndex += 1;
          if (idx >= totalChunks) break;
          if (controller.signal.aborted) break;
          await uploadOneChunk(idx);
        }
      });

      await Promise.all(workers);
      if (controller.signal.aborted) return;

      setPhase("processing");
      setProgressPct(95);
      setStatusMessage("Assembling file and running report calculations...");

      const completeRes = await apiFetch(
        `/api/reports/master-upload/${jobId}/complete/`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRFToken": getCookie("csrftoken") || "",
          },
        }
      );

      if (!completeRes.ok) {
        const errBody = await completeRes.json().catch(() => ({}));
        throw new Error(
          errBody.detail || `Assembly failed (HTTP ${completeRes.status})`
        );
      }

      const completeData = await completeRes.json();
      if (completeData.status === "COMPLETED") {
        setPhase("completed");
        setProgressPct(100);
        const cohorts: GeneratedCohortSummary[] =
          completeData.summary?.departments_generated || [];
        setGeneratedCohorts(cohorts);
        setWarnings(completeData.summary?.warnings || []);
        setStatusMessage(
          completeData.progress_message || "Report generation complete."
        );
        toast.success(`Generated ${cohorts.length} department report(s).`);
      } else if (completeData.status === "FAILED") {
        setPhase("error");
        setErrorDetail(completeData.error_message || "Processing failed.");
      } else {
        await pollJobStatus(jobId);
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      setPhase("error");
      setErrorDetail(
        err instanceof Error ? err.message : "Unexpected upload error."
      );
      toast.error(err instanceof Error ? err.message : "Master upload failed.");
    }
  };

  const handleGenerateFromPortalDb = async () => {
    setPhase("processing");
    setProgressPct(45);
    setStatusMessage(`Aggregating live student & offer records for ${dbBatch} (${dbProgram})...`);
    setErrorDetail("");
    setGeneratedCohorts([]);

    try {
      const res = await apiFetch("/api/reports/generate-from-db/", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": getCookie("csrftoken") || "",
        },
        body: JSON.stringify({
          batch: dbBatch,
          program: dbProgram,
        }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.detail || `Generation failed (HTTP ${res.status})`);
      }
      const data = await res.json();
      const s = data.summary || {};
      const stats = data.report?.statistics || {};
      setPhase("completed");
      setProgressPct(100);
      setStatusMessage("Live portal data synced and recalculated.");
      setGeneratedCohorts([
        {
          report_id: data.report?.id,
          batch: s.batch || dbBatch,
          program: s.program || dbProgram,
          admitted: s.admitted ?? 0,
          interested: s.interested ?? 0,
          eligible: s.eligible ?? 0,
          students_placed: stats.students_placed ?? s.placed_offers ?? 0,
          total_offers: stats.total_offers ?? s.placed_offers ?? 0,
          companies_visited: stats.companies_visited ?? s.companies_visited ?? 0,
          placement_pct: stats.placement_pct_of_interested ?? 0,
          avg_salary_lpa: stats.salary?.avg ?? null,
        },
      ]);
      toast.success(`Report generated for ${s.program || dbProgram} (${dbBatch})`);
    } catch (err) {
      setPhase("error");
      setErrorDetail(err instanceof Error ? err.message : "Database generation failed.");
      toast.error("Failed to generate report from portal DB.");
    }
  };

  const isBusy = phase === "uploading" || phase === "processing";

  return (
    <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-3xl overflow-hidden rounded-lg border border-slate-200 bg-white shadow-2xl">
        {/* Header bar matching TCET portal style */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-[#153f74] px-5 py-3.5 text-white">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="h-5 w-5 text-blue-200" />
            <div>
              <h2 className="text-sm font-bold tracking-wide">
                Generate Department Placement Report
              </h2>
              <p className="text-[11px] text-blue-100">
                Upload Master Database (&le; 500 MB) or calculate directly from live Portal DB
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={isBusy ? handleCancelUpload : onClose}
            className="rounded bg-transparent p-1.5 text-white hover:bg-white/15"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex border-b border-slate-200 bg-slate-50 px-5 pt-2.5 gap-2">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              resetJobState();
              setMode("file");
            }}
            className={`inline-flex items-center gap-1.5 rounded-t-md border px-3.5 py-2 text-xs font-semibold transition-colors ${
              mode === "file"
                ? "border-slate-200 border-b-white bg-white text-[#153f74] -mb-px"
                : "border-transparent bg-transparent text-slate-600 hover:text-slate-900"
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            Upload Master Database (&le; 500 MB)
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              resetJobState();
              setMode("portal_db");
            }}
            className={`inline-flex items-center gap-1.5 rounded-t-md border px-3.5 py-2 text-xs font-semibold transition-colors ${
              mode === "portal_db"
                ? "border-slate-200 border-b-white bg-white text-[#153f74] -mb-px"
                : "border-transparent bg-transparent text-slate-600 hover:text-slate-900"
            }`}
          >
            <Database className="h-3.5 w-3.5" />
            Sync from Live Portal DB
          </button>
        </div>

        <div className="max-h-[75vh] overflow-y-auto p-5 space-y-4">
          {mode === "file" ? (
            <>
              {/* Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!isBusy) setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  if (!isBusy && e.dataTransfer.files?.[0]) {
                    handleSelectFile(e.dataTransfer.files[0]);
                  }
                }}
                onClick={() => !isBusy && fileInputRef.current?.click()}
                className={`cursor-pointer rounded-lg border-2 border-dashed p-5 text-center transition-colors ${
                  dragActive
                    ? "border-[#0059b3] bg-blue-50/70"
                    : "border-slate-300 bg-slate-50/70 hover:border-[#0059b3] hover:bg-blue-50/30"
                } ${isBusy ? "pointer-events-none opacity-60" : ""}`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xlsm,.xls,.csv,.tsv"
                  className="hidden"
                  onChange={(e) => handleSelectFile(e.target.files?.[0] || null)}
                />
                <Upload className="mx-auto mb-2 h-7 w-7 text-[#0059b3]" />
                {file ? (
                  <div>
                    <p className="text-sm font-semibold text-slate-800">{file.name}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {(file.size / (1024 * 1024)).toFixed(2)} MB &bull; Ready for 4-worker parallel chunked upload (4 MB/chunk)
                    </p>
                  </div>
                ) : (
                  <div>
                    <p className="text-sm font-semibold text-slate-700">
                      Drop Master Database workbook or CSV here, or click to browse
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Supports <code>.xlsx</code>, <code>.xlsm</code>, <code>.xls</code>, <code>.csv</code>, <code>.tsv</code> up to <strong>500 MB</strong> (official 4-sheet workbooks or raw multi-department rosters)
                    </p>
                  </div>
                )}
              </div>

              {/* Target Configuration Grid */}
              <div className="grid grid-cols-1 gap-3 rounded-md border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-600 mb-1">
                    Default Batch
                  </label>
                  <input
                    type="text"
                    disabled={isBusy}
                    value={targetBatch}
                    onChange={(e) => setTargetBatch(e.target.value)}
                    placeholder="e.g. 2027 (or blank to auto-detect)"
                    list="upload-batch-options"
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#0059b3] focus:outline-none"
                  />
                  <datalist id="upload-batch-options">
                    {batches.map((b) => (
                      <option key={b} value={b} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-600 mb-1">
                    Department Filter
                  </label>
                  <select
                    disabled={isBusy}
                    value={targetProgram}
                    onChange={(e) => setTargetProgram(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#0059b3] focus:outline-none"
                  >
                    <option value="AUTO">
                      Auto-detect & generate every department in file
                    </option>
                    {departments.map((d) => (
                      <option key={d.code} value={d.code}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-600 mb-1">
                    Import Mode
                  </label>
                  <select
                    disabled={isBusy}
                    value={importMode}
                    onChange={(e) =>
                      setImportMode(e.target.value === "merge" ? "merge" : "replace")
                    }
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#0059b3] focus:outline-none"
                  >
                    <option value="replace">Replace cohort report cleanly</option>
                    <option value="merge">Merge &amp; append into existing</option>
                  </select>
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-3 rounded-md border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Aggregates verified portal students (consent, opt-out, eligibility, KTs), placement offers, and registered drives directly into the official 4-sheet structure with calculated Phase-I processes, Dual Offers, Company Counts, and Salary statistics.
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-600 mb-1">
                    Batch Year
                  </label>
                  <input
                    type="text"
                    disabled={isBusy}
                    value={dbBatch}
                    onChange={(e) => setDbBatch(e.target.value)}
                    list="upload-batch-options"
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#0059b3] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-600 mb-1">
                    Department / Program
                  </label>
                  <select
                    disabled={isBusy}
                    value={dbProgram}
                    onChange={(e) => setDbProgram(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#0059b3] focus:outline-none"
                  >
                    {departments.map((d) => (
                      <option key={d.code} value={d.code}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* Progress bar & streaming metrics */}
          {(phase === "uploading" || phase === "processing") && (
            <div className="rounded-md border border-blue-200 bg-blue-50/60 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-[#153f74]">
                <span className="flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin text-[#0059b3]" />
                  {statusMessage}
                </span>
                <span>{progressPct}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-blue-100">
                <div
                  className="h-full bg-[#0059b3] transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.max(4, progressPct))}%` }}
                />
              </div>
              {uploadStats && phase === "uploading" && (
                <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-600">
                  <span>
                    {uploadStats.uploadedMb} / {uploadStats.totalMb} MB uploaded (
                    {uploadStats.doneChunks}/{uploadStats.totalChunks} chunks)
                  </span>
                  <span className="font-mono font-semibold text-[#153f74]">
                    {uploadStats.speedMbps} MB/s
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Error banner */}
          {phase === "error" && (
            <div className="flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
              <div>
                <p className="font-semibold">Generation did not complete</p>
                <p className="mt-0.5 text-red-700">{errorDetail}</p>
              </div>
            </div>
          )}

          {/* Generated Department Reports Summary */}
          {phase === "completed" && generatedCohorts.length > 0 && (
            <div className="space-y-2.5 rounded-md border border-emerald-200 bg-emerald-50/50 p-3.5">
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-900">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Calculated &amp; Saved {generatedCohorts.length} Department Report(s)
              </div>

              <div className="overflow-x-auto rounded border border-slate-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-2.5 py-2">Batch</th>
                      <th className="px-2.5 py-2">Dept</th>
                      <th className="px-2.5 py-2 text-right">Interested</th>
                      <th className="px-2.5 py-2 text-right">Placed</th>
                      <th className="px-2.5 py-2 text-right">Companies</th>
                      <th className="px-2.5 py-2 text-right">% Placed</th>
                      <th className="px-2.5 py-2 text-right">Avg LPA</th>
                      <th className="px-2.5 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {generatedCohorts.map((c) => (
                      <tr key={`${c.batch}-${c.program}`} className="hover:bg-blue-50/40">
                        <td className="px-2.5 py-1.5 font-medium">{c.batch}</td>
                        <td className="px-2.5 py-1.5 font-bold text-[#153f74]">
                          {c.program}
                        </td>
                        <td className="px-2.5 py-1.5 text-right">{c.interested}</td>
                        <td className="px-2.5 py-1.5 text-right font-semibold text-emerald-700">
                          {c.students_placed}
                        </td>
                        <td className="px-2.5 py-1.5 text-right">{c.companies_visited}</td>
                        <td className="px-2.5 py-1.5 text-right">{c.placement_pct}%</td>
                        <td className="px-2.5 py-1.5 text-right">
                          {c.avg_salary_lpa != null ? `${c.avg_salary_lpa.toFixed(2)}` : "—"}
                        </td>
                        <td className="px-2.5 py-1.5 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              onSuccessSelectReport(c.batch, c.program);
                              onClose();
                            }}
                            className="rounded bg-[#0059b3] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#153f74]"
                          >
                            Open
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {warnings.length > 0 && (
                <p className="text-[11px] text-amber-800">
                  Note: {warnings.slice(0, 3).join(" | ")}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-5 py-3">
          {isBusy ? (
            <button
              type="button"
              onClick={handleCancelUpload}
              className="rounded border border-red-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
            >
              Cancel Upload
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Close
            </button>
          )}

          {mode === "file" ? (
            <button
              type="button"
              disabled={!file || isBusy}
              onClick={handleStartFileUpload}
              className="inline-flex items-center gap-1.5 rounded bg-[#0059b3] px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-[#153f74] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              {phase === "completed" ? "Upload Another File" : "Upload & Generate Reports"}
            </button>
          ) : (
            <button
              type="button"
              disabled={!dbBatch.trim() || isBusy}
              onClick={handleGenerateFromPortalDb}
              className="inline-flex items-center gap-1.5 rounded bg-[#0059b3] px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-[#153f74] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Generate From Portal DB
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
