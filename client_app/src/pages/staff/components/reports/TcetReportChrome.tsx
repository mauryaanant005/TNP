import React from "react";
import { DEFAULT_SIGNATORIES, SignatoriesMap, Signatory } from "./types";

interface HeaderProps {
  formCode: string;
  refNo?: string;
  title: string;
  subtitle?: string;
  revision?: string;
  dateStr?: string;
  legend?: string;
}

export const TcetFormHeader: React.FC<HeaderProps> = ({
  formCode,
  refNo,
  title,
  subtitle,
  revision = "B",
  dateStr,
  legend,
}) => {
  return (
    <div className="mb-3 border-b border-slate-300 pb-2 text-slate-900">
      <div className="text-center">
        <div className="text-sm font-bold tracking-wide text-slate-900">
          TCET
        </div>
        <h2 className="text-sm font-bold text-slate-900">{title}</h2>
        {subtitle && (
          <p className="text-xs font-semibold text-slate-700">{subtitle}</p>
        )}
      </div>

      <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-2 text-[11px] font-medium text-slate-800">
        <div className="space-y-0.5">
          <div className="font-semibold">{formCode}</div>
          {refNo && <div>{refNo.startsWith("REF") ? refNo : `REF: ${refNo}`}</div>}
        </div>
        <div className="text-right space-y-0.5">
          <div className="font-semibold">Revision: {revision}</div>
          {dateStr && <div>{dateStr}</div>}
        </div>
      </div>

      {legend && (
        <p className="mt-1 text-center text-[10px] font-medium text-slate-700">
          {legend}
        </p>
      )}
    </div>
  );
};

interface FooterProps {
  signatories?: SignatoriesMap;
  dueDate?: string;
  completionDate?: string;
  reasonIfLate?: string;
  copyTo?: string[];
  showPrincipal?: boolean;
  showVicePrincipal?: boolean;
  showPlacementCoordinator?: boolean;
  compact?: boolean;
}

export const TcetFormFooter: React.FC<FooterProps> = ({
  signatories,
  dueDate,
  completionDate,
  reasonIfLate,
  copyTo,
  showPrincipal = false,
  showVicePrincipal = true,
  showPlacementCoordinator = false,
  compact = false,
}) => {
  const sigs = {
    ...DEFAULT_SIGNATORIES,
    ...(signatories || {}),
  } as SignatoriesMap & { principal?: Signatory };

  const blocks: Array<{ key: string; name: string; role: string; date?: string }> = [];
  if (sigs.clerk) {
    blocks.push({
      key: "clerk",
      name: sigs.clerk.name || "Rajesh Singh",
      role: sigs.clerk.designation || "Sr.Clerk",
      date: sigs.clerk.date,
    });
  }
  if (showPlacementCoordinator) {
    blocks.push({
      key: "coord",
      name: sigs.placement_officer?.name || "Rupali Mane",
      role: "Placement Co-ordinator",
      date: sigs.placement_officer?.date,
    });
  }
  if (sigs.placement_officer) {
    blocks.push({
      key: "po",
      name: sigs.placement_officer.name || "Rupali Mane",
      role: sigs.placement_officer.designation || "Dy.(Placement Officer)",
      date: sigs.placement_officer.date,
    });
  }
  if (sigs.dean) {
    blocks.push({
      key: "dean",
      name: sigs.dean.name || "Dr. Zahir Aalam",
      role: sigs.dean.designation || "Dean(TP&IL)",
      date: sigs.dean.date,
    });
  }
  if (showVicePrincipal && sigs.vice_principal) {
    blocks.push({
      key: "vp",
      name: sigs.vice_principal.name || "Dr. R.R.Sedamkar",
      role: sigs.vice_principal.designation || "Vice-Principal",
      date: sigs.vice_principal.date,
    });
  }
  if (showPrincipal) {
    blocks.push({
      key: "principal",
      name: sigs.principal?.name || "Dr. B.K.Mishra",
      role: sigs.principal?.designation || "Principal",
      date: sigs.principal?.date,
    });
  }

  return (
    <div className="mt-5 border-t border-slate-300 pt-4 text-[11px] text-slate-800 print-break-avoid">
      <div
        className={`grid gap-4 text-center ${
          compact ? "grid-cols-3" : "grid-cols-2 sm:grid-cols-4 lg:grid-cols-5"
        }`}
      >
        {blocks.map((b) => (
          <div key={b.key} className="pt-4">
            <div className="font-semibold text-slate-900">({b.name})</div>
            <div className="text-[10px] text-slate-700">{b.role}</div>
            <div className="mt-0.5 text-[10px] text-slate-500">
              Date: {b.date || "____/____/____"}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-4 border-t border-slate-200 pt-2.5 text-[10px] text-slate-700">
        <div className="space-y-0.5">
          <div>
            <span className="font-semibold">Due Date:</span>{" "}
            {dueDate || "—"}
          </div>
          <div>
            <span className="font-semibold">Completion Date:</span>{" "}
            {completionDate || "—"}
          </div>
          <div>
            <span className="font-semibold">
              If not completed as per due date (Reason):
            </span>{" "}
            {reasonIfLate || "—"}
          </div>
        </div>

        {copyTo && copyTo.length > 0 && (
          <div className="text-left">
            <div className="font-semibold text-slate-800">Copy To:</div>
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-slate-700">
              {copyTo.map((c) => (
                <span key={c}>{c}</span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
