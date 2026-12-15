/**
 * Shared print page styles passed to `useReactToPrint` across every notice
 * generator (Placement, Internship, Training, Infrastructure, Duty Chart,
 * and Company Notice) so browser print dialogs and PDF exports match screen preview.
 */
export const NOTICE_PRINT_PAGE_STYLE = `
  @page {
    size: A4 portrait;
    margin: 0 !important;
  }
  @media print {
    html,
    body {
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
  }
`;
