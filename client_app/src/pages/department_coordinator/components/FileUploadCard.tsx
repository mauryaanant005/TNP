import React, { useRef, useState } from "react";
import { AlertCircle, Eye, FileSpreadsheet, Info, Trash2, Upload } from "lucide-react";
import { cn } from "@/lib/utils";

export const MAX_ACADEMIC_FILE_SIZE_MB = 10;
export const MAX_ACADEMIC_FILE_SIZE_BYTES = MAX_ACADEMIC_FILE_SIZE_MB * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set(["csv", "xlsx", "xls"]);

export const formatFileSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

interface FileUploadCardProps {
  title: string;
  description: string;
  selectedFile: File | null;
  onFileChange: (file: File | null) => void;
  onPreview: () => void;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  formType: string;
  department?: string | null;
  isPreviewing?: boolean;
  isSubmitting?: boolean;
}

export function FileUploadCard({
  title,
  description,
  selectedFile,
  onFileChange,
  onPreview,
  onSubmit,
  formType,
  department,
  isPreviewing = false,
  isSubmitting = false,
}: FileUploadCardProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSelectFile = (file: File | null) => {
    setValidationError(null);
    if (!file) {
      onFileChange(null);
      return;
    }

    const ext = file.name.split(".").pop()?.toLowerCase() || "";
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      setValidationError(
        `Unsupported format ".${ext}". Allowed formats: CSV, XLSX, XLS.`
      );
      if (inputRef.current) inputRef.current.value = "";
      onFileChange(null);
      return;
    }

    if (file.size > MAX_ACADEMIC_FILE_SIZE_BYTES) {
      setValidationError(
        `Selected file (${formatFileSize(file.size)}) exceeds the ${MAX_ACADEMIC_FILE_SIZE_MB} MB size limit.`
      );
      if (inputRef.current) inputRef.current.value = "";
      onFileChange(null);
      return;
    }

    onFileChange(file);
  };

  const handleClearFile = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setValidationError(null);
    if (inputRef.current) {
      inputRef.current.value = "";
    }
    onFileChange(null);
  };

  return (
    <div className="relative group">
      <div className="absolute -inset-1 bg-gradient-to-r from-blue-600 to-blue-600 rounded-2xl blur opacity-25 group-hover:opacity-40 transition duration-1000 group-hover:duration-200" />
      <div className="relative h-full bg-gradient-to-b from-blue-900 to-blue-800 text-white p-8 rounded-xl shadow-2xl flex flex-col">
        <div className="flex items-start justify-between gap-2 mb-2">
          <h3 className="text-2xl font-bold bg-gradient-to-r from-blue-300 to-blue-100 bg-clip-text text-transparent">
            {title}
          </h3>
          {department && (
            <span className="shrink-0 text-xs font-semibold px-2.5 py-1 rounded-full bg-blue-700/80 border border-blue-400/40 text-blue-100">
              Dept: {department}
            </span>
          )}
        </div>
        <p className="text-blue-200 mb-4 text-sm">{description}</p>

        <div className="flex items-center gap-2 text-xs text-blue-100 bg-blue-950/50 border border-blue-400/30 rounded-lg px-3 py-2 mb-4">
          <Info className="w-4 h-4 text-blue-300 shrink-0" />
          <span>
            Supported formats: <strong>CSV, XLSX, XLS</strong> · Max file size:{" "}
            <strong>{MAX_ACADEMIC_FILE_SIZE_MB} MB</strong>
          </span>
        </div>

        {validationError && (
          <div className="flex items-start gap-2 text-xs text-red-100 bg-red-900/60 border border-red-400/50 rounded-lg px-3 py-2 mb-4">
            <AlertCircle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
            <span>{validationError}</span>
          </div>
        )}

        <form onSubmit={onSubmit} className="space-y-4 flex-1 flex flex-col">
          <input type="hidden" value={formType} name="formType" />

          <div className="flex-1 flex flex-col justify-center">
            <label
              htmlFor={`file-${formType}`}
              className={cn(
                "relative group cursor-pointer w-full min-h-[180px] p-5 flex flex-col items-center justify-center border-2 border-dashed rounded-lg transition-colors",
                selectedFile
                  ? "border-emerald-400 bg-blue-950/40"
                  : "border-blue-400 hover:border-blue-300"
              )}
            >
              <input
                ref={inputRef}
                id={`file-${formType}`}
                type="file"
                className="hidden"
                onChange={(e) =>
                  handleSelectFile(e.target.files ? e.target.files[0] : null)
                }
                accept=".csv,.xlsx,.xls"
              />

              {selectedFile ? (
                <div className="w-full flex flex-col items-center text-center gap-2">
                  <FileSpreadsheet className="w-11 h-11 text-emerald-300" />
                  <p className="text-sm font-semibold text-white break-all px-2">
                    {selectedFile.name}
                  </p>
                  <p className="text-xs text-blue-200">
                    Size: {formatFileSize(selectedFile.size)} (Limit: {MAX_ACADEMIC_FILE_SIZE_MB} MB)
                  </p>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="text-xs px-2.5 py-1 rounded bg-blue-800/80 border border-blue-400/40 text-blue-100">
                      Click to replace
                    </span>
                    <button
                      type="button"
                      onClick={handleClearFile}
                      className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded bg-red-600/80 hover:bg-red-600 text-white transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <Upload className="w-11 h-11 text-blue-300 mb-3" />
                  <span className="text-sm text-blue-200 text-center">
                    Drag &amp; drop your file here or click to browse
                  </span>
                  <span className="text-xs text-blue-300 mt-1.5">
                    CSV, XLSX, XLS · Max {MAX_ACADEMIC_FILE_SIZE_MB} MB
                  </span>
                </>
              )}
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              disabled={!selectedFile || isPreviewing || isSubmitting}
              onClick={onPreview}
              className={cn(
                "w-full py-3 px-4 rounded-lg font-medium text-sm inline-flex items-center justify-center gap-2 border transition-all",
                !selectedFile || isPreviewing || isSubmitting
                  ? "border-blue-500/30 bg-blue-950/30 text-blue-300/50 cursor-not-allowed"
                  : "border-blue-300/60 bg-blue-950/60 text-white hover:bg-blue-900"
              )}
            >
              <Eye className="w-4 h-4" />
              {isPreviewing ? "Loading Preview..." : "Preview Data"}
            </button>

            <button
              type="submit"
              disabled={!selectedFile || isPreviewing || isSubmitting}
              className={cn(
                "w-full py-3 px-4 rounded-lg font-medium text-sm shadow-lg transition-all",
                !selectedFile || isPreviewing || isSubmitting
                  ? "bg-blue-500/40 text-blue-100/60 cursor-not-allowed"
                  : "bg-gradient-to-r from-blue-500 to-blue-400 text-white hover:from-blue-400 hover:to-blue-300 active:scale-95"
              )}
            >
              {isSubmitting ? "Uploading..." : "Upload File"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
