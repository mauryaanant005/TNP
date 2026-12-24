import { NoticeLayoutSpacing } from "../placement/placementNoticeRoles";

export interface InfraTableRow {
  particulars: string;
  requirements: string;
  remarks: string;
}

export interface InfraAdditionalDefaults {
  toName: string;
  toDesignation: string;
  toInstitution: string;
  toAddressLine1: string;
  toAddressLine2: string;
  toCity: string;
  toPin: string;
  senderName: string;
  senderDesignation: string;
  senderInstitution: string;
  senderAddressLine1: string;
  senderAddressLine2: string;
  senderCity: string;
  senderPin: string;
  salutation: string;
  closingParagraph: string;
  thankingLine: string;
  regardsLine: string;
  signatoryName: string;
  signatoryDesignation: string;
  copyTo: string;
}

export interface InfraFormData extends InfraAdditionalDefaults {
  refNo: string;
  date: string;
  subject: string;
  introParagraph: string;
  note: string;
  tableRows: InfraTableRow[];
  layoutSpacing?: NoticeLayoutSpacing;
}

export const INFRA_ADDITIONAL_DEFAULTS: Readonly<InfraAdditionalDefaults> = {
  toName: "The Principal",
  toDesignation: "",
  toInstitution: "TCET",
  toAddressLine1: "Kandivali East",
  toAddressLine2: "",
  toCity: "Mumbai",
  toPin: "400101",
  senderName: "Dr. Zahir Aalam",
  senderDesignation: "Dean (TP&IL)",
  senderInstitution: "TCET",
  senderAddressLine1: "Kandivali East",
  senderAddressLine2: "",
  senderCity: "Mumbai",
  senderPin: "400101",
  salutation: "Respected Sir,",
  closingParagraph:
    "Please advise to the respective department about the necessary arrangements mentioned above for the smooth conduction of the Program.",
  thankingLine: "Thanking you.",
  regardsLine: "Yours Sincerely,",
  signatoryName: "Dr. Zahir Aalam",
  signatoryDesignation: "Dean (TP&IL)",
  copyTo:
    "Principal / Vice-Principal / All Deans / HODs / Section in charges / Librarian / Mr. Binay Vyas",
};

export const getInfraAdditionalDefaults = (): InfraAdditionalDefaults => ({
  ...INFRA_ADDITIONAL_DEFAULTS,
});

export const INFRA_DEFAULT_TABLE_ROWS: readonly InfraTableRow[] = [
  { particulars: "Infrastructure", requirements: "", remarks: "" },
  { particulars: "Human Resource", requirements: "", remarks: "" },
  { particulars: "ICT", requirements: "", remarks: "" },
  { particulars: "Maintenance", requirements: "", remarks: "" },
];

export const getInitialInfraFormData = (): InfraFormData => ({
  refNo: `TCET/ T&P/IB/        /${new Date().getFullYear()}.`,
  date: new Date().toISOString().split("T")[0],
  subject: "",
  introParagraph: "",
  note: "",
  tableRows: INFRA_DEFAULT_TABLE_ROWS.map((r) => ({ ...r })),
  ...getInfraAdditionalDefaults(),
});

/**
 * Normalize a loaded draft's formData without overwriting intentionally
 * edited or cleared fields, while migrating legacy drafts that stored
 * Address Line 1 in `toCity`/`senderCity` and `"Mumbai – 400101"` in `*Pin`.
 */
export const normalizeLoadedInfraFormData = (
  raw: Partial<InfraFormData> | null | undefined
): InfraFormData => {
  const base = getInitialInfraFormData();
  if (!raw || typeof raw !== "object") return base;

  const normalized: InfraFormData = {
    ...base,
    ...raw,
    tableRows:
      Array.isArray(raw.tableRows) && raw.tableRows.length > 0
        ? raw.tableRows.map((r) => ({
            particulars: r?.particulars ?? "",
            requirements: r?.requirements ?? "",
            remarks: r?.remarks ?? "",
          }))
        : base.tableRows,
  };

  if (raw.toAddressLine1 === undefined) {
    if (raw.toCity === "Kandivali East" && raw.toPin === "Mumbai – 400101") {
      normalized.toAddressLine1 = "Kandivali East";
      normalized.toCity = "Mumbai";
      normalized.toPin = "400101";
    } else if (raw.toCity !== undefined) {
      normalized.toAddressLine1 = "";
    }
  }

  if (raw.senderAddressLine1 === undefined) {
    if (
      raw.senderCity === "Kandivali East" &&
      raw.senderPin === "Mumbai – 400101"
    ) {
      normalized.senderAddressLine1 = "Kandivali East";
      normalized.senderCity = "Mumbai";
      normalized.senderPin = "400101";
    } else if (raw.senderCity !== undefined) {
      normalized.senderAddressLine1 = "";
    }
  }

  return normalized;
};
