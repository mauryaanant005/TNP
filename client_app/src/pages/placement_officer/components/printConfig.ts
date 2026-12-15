import { useEffect, useRef, useState } from "react";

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

const A4_WIDTH_PX = 794;

/**
 * Computes a proportional CSS `zoom` factor so an exact 210mm (794px) A4 notice
 * sheet fits cleanly inside any preview pane width without distorting internal
 * line breaks, column widths, or right-edge alignment. Print mode resets zoom to 1.
 */
export function useA4PreviewZoom() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [previewZoom, setPreviewZoom] = useState(1);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateZoom = () => {
      const available = el.clientWidth;
      if (available <= 0) return;
      const next = Math.min(1, Math.max(0.25, (available - 4) / A4_WIDTH_PX));
      setPreviewZoom(Number(next.toFixed(4)));
    };

    updateZoom();

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateZoom);
      return () => window.removeEventListener("resize", updateZoom);
    }

    const observer = new ResizeObserver(updateZoom);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return { containerRef, previewZoom };
}
