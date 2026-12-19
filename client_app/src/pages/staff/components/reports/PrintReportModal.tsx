import React, { useEffect, useRef, useState } from "react";
import { useReactToPrint } from "react-to-print";
import { Printer, X, FileText, Layers } from "lucide-react";
import {
  PlacementReport,
  PlacementRegisterEntry,
  CompanyRecord,
  PhaseWiseReport,
} from "./types";
import { ReportTab } from "./ReportTab";
import { PhaseWiseTab } from "./PhaseWiseTab";
import { ListOfCompanyTab } from "./ListOfCompanyTab";
import { PlacementRegisterTab } from "./PlacementRegisterTab";

type ViewOption = "report" | "phasewise" | "companies" | "register" | "all";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  report: PlacementReport;
  entries: PlacementRegisterEntry[];
  companies: CompanyRecord[];
  phaseReports: PhaseWiseReport[];
  defaultView?: "report" | "phasewise" | "companies" | "register";
}

const defaultOrientationFor = (
  view: ViewOption
): "landscape" | "portrait" => {
  if (view === "phasewise" || view === "companies") return "portrait";
  return "landscape";
};

export const PrintReportModal: React.FC<Props> = ({
  isOpen,
  onClose,
  report,
  entries,
  companies,
  phaseReports,
  defaultView = "report",
}) => {
  const [viewMode, setViewMode] = useState<ViewOption>(defaultView);
  const [orientation, setOrientation] = useState<"landscape" | "portrait">(() =>
    defaultOrientationFor(defaultView)
  );
  const printAreaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      setViewMode(defaultView);
      setOrientation(defaultOrientationFor(defaultView));
    }
  }, [isOpen, defaultView]);

  const isSheet1Large = report.program === "ALL" && (viewMode === "report" || viewMode === "all");
  const pageSizeCss =
    orientation === "landscape"
      ? isSheet1Large
        ? "A3 landscape"
        : "A4 landscape"
      : "A4 portrait";

  const marginCss = orientation === "portrait" ? "6mm" : "7mm";
  const dynamicPageCss = `
    @page {
      size: ${pageSizeCss};
      margin: ${marginCss} !important;
    }
    @media print {
      @page {
        size: ${pageSizeCss};
        margin: ${marginCss} !important;
      }
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        width: 100% !important;
        max-width: none !important;
        height: auto !important;
        background: #ffffff !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .tcet-official-table {
        width: 100% !important;
        border-collapse: collapse !important;
        border: 1.5px solid #1e293b !important;
      }
      .tcet-official-table th,
      .tcet-official-table td {
        border: 1px solid #334155 !important;
      }
      .tcet-official-table td.tcet-vspan-top {
        border-bottom: 0 !important;
      }
      .tcet-official-table td.tcet-vspan-cont {
        border-top: 0 !important;
        border-bottom: 0 !important;
      }
      .tcet-official-table td.tcet-vspan-end {
        border-top: 0 !important;
      }
    }
  `;

  const handlePrint = useReactToPrint({
    contentRef: printAreaRef,
    documentTitle: `TCET_Placement_Report_${report.program}_${report.batch}_${viewMode}`,
    pageStyle: dynamicPageCss,
  });

  if (!isOpen) return null;

  const companyNames = Array.from(
    new Set([
      ...companies.map((c) => c.company_name),
      ...entries.map((e) => e.employer_name),
    ])
  ).filter(Boolean);

  return (
    <div className="fixed inset-0 z-[1100] flex flex-col bg-slate-900/65 backdrop-blur-[1px]">
      {/* Modal Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-[#153f74] px-6 py-3 text-white shadow-md no-print">
        <div className="flex items-center gap-3">
          <FileText className="h-5 w-5 text-blue-200" />
          <div>
            <h3 className="text-sm font-bold">
              Print Preview — {report.program} ({report.batch} Batch)
            </h3>
            <p className="text-[11px] text-blue-100">
              Official{" "}
              {pageSizeCss === "A3 landscape"
                ? "A3 Landscape"
                : orientation === "landscape"
                ? "A4 Landscape"
                : "A4 Portrait"}{" "}
              Printable Output (including Statistical Charts)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-md bg-white/10 p-0.5 text-xs">
            {(
              [
                { key: "report", label: "Sheet 1: Report" },
                { key: "phasewise", label: "Sheet 2: Phase-wise" },
                { key: "companies", label: "Sheet 3: Companies" },
                { key: "register", label: "Sheet 4: Register" },
                { key: "all", label: "Complete 4-Sheet Pack" },
              ] as { key: ViewOption; label: string }[]
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => {
                  setViewMode(opt.key);
                  setOrientation(defaultOrientationFor(opt.key));
                }}
                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-semibold transition-colors ${viewMode === opt.key
                    ? "bg-white text-[#153f74] shadow-sm"
                    : "bg-transparent text-blue-100 hover:bg-white/10 hover:text-white"
                  }`}
              >
                {opt.key === "all" && <Layers className="h-3 w-3" />}
                {opt.label}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-md bg-white/10 p-0.5 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setOrientation("landscape")}
              className={`rounded px-2.5 py-1 transition-colors ${
                orientation === "landscape"
                  ? "bg-white text-[#153f74] shadow-sm"
                  : "bg-transparent text-blue-100 hover:bg-white/10 hover:text-white"
              }`}
            >
              Landscape
            </button>
            <button
              type="button"
              onClick={() => setOrientation("portrait")}
              className={`rounded px-2.5 py-1 transition-colors ${
                orientation === "portrait"
                  ? "bg-white text-[#153f74] shadow-sm"
                  : "bg-transparent text-blue-100 hover:bg-white/10 hover:text-white"
              }`}
            >
              Portrait
            </button>
          </div>

          <button
            type="button"
            onClick={() => handlePrint()}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#0059b3] px-3.5 py-1.5 text-xs font-semibold text-white ring-1 ring-white/25 hover:bg-blue-500"
          >
            <Printer className="h-3.5 w-3.5" /> Print / Save PDF
          </button>

          <button
            type="button"
            onClick={onClose}
            className="rounded-md bg-transparent p-1.5 text-white hover:bg-white/15"
            aria-label="Close print preview"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Preview Sheet Surface */}
      <div className="flex-1 overflow-auto bg-slate-200 p-6">
        <div
          ref={printAreaRef}
          className={
            viewMode === "all"
              ? `mx-auto space-y-8 print:space-y-0 print-only-container ${
                  orientation === "portrait" ? "print-portrait" : ""
                }`
              : `mx-auto max-w-full print:max-w-none print:w-full print:min-h-0 ${
                  orientation === "landscape"
                    ? isSheet1Large
                      ? "w-[390mm] min-h-[277mm]"
                      : "w-[297mm] min-h-[210mm]"
                    : "w-[210mm] min-h-[297mm] print-portrait"
                } space-y-5 bg-white p-[8mm] print:p-0 text-slate-900 shadow-xl print:shadow-none print-only-container box-border`
          }
        >
          <style>{dynamicPageCss}</style>

          {(viewMode === "report" || viewMode === "all") && (
            <div
              className={
                viewMode === "all"
                  ? `mx-auto max-w-full print:max-w-none print:w-full ${
                      orientation === "portrait"
                        ? "w-[210mm]"
                        : report.program === "ALL"
                        ? "w-[390mm]"
                        : "w-[297mm]"
                    } bg-white p-[8mm] shadow-xl box-border print:shadow-none print:p-0`
                  : ""
              }
            >
              <ReportTab
                report={report}
                entries={entries}
                phaseReports={phaseReports}
                onUpdateReport={() => {}}
              />
            </div>
          )}

          {(viewMode === "phasewise" || viewMode === "all") && (
            <div
              className={
                viewMode === "all"
                  ? `mx-auto max-w-full print:max-w-none print:w-full ${
                      orientation === "landscape" ? "w-[297mm]" : "w-[210mm]"
                    } bg-white p-[8mm] shadow-xl box-border print:shadow-none print:p-0 print-page-break`
                  : ""
              }
            >
              <PhaseWiseTab
                report={report}
                phaseReports={phaseReports}
                onUpdatePhases={() => {}}
                subtab="ALL"
              />
            </div>
          )}

          {(viewMode === "companies" || viewMode === "all") && (
            <div
              className={
                viewMode === "all"
                  ? `mx-auto max-w-full print:max-w-none print:w-full ${
                      orientation === "landscape" ? "w-[297mm]" : "w-[210mm]"
                    } bg-white p-[8mm] shadow-xl box-border print:shadow-none print:p-0 print-page-break`
                  : ""
              }
            >
              <ListOfCompanyTab
                report={report}
                companies={companies}
                onUpdateCompanies={() => {}}
                forceShowAll
              />
            </div>
          )}

          {(viewMode === "register" || viewMode === "all") && (
            <div
              className={
                viewMode === "all"
                  ? `mx-auto max-w-full print:max-w-none print:w-full ${
                      orientation === "landscape" ? "w-[297mm]" : "w-[210mm]"
                    } bg-white p-[8mm] shadow-xl box-border print:shadow-none print:p-0 print-page-break`
                  : ""
              }
            >
              <PlacementRegisterTab
                report={report}
                entries={entries}
                companyNames={companyNames}
                onUpdateEntries={() => {}}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
