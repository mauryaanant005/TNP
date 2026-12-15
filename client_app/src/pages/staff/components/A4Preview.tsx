import React, { useEffect, useRef, useState } from "react";

/** Standard A4 portrait width in CSS pixels at 96 DPI (210mm ≈ 793.7px). */
const A4_WIDTH_PX = 794;
const A4_MIN_HEIGHT_PX = 1123;

interface A4PreviewProps {
  children: React.ReactNode;
  /** Zoom percentage relative to fit-to-width (default 100). */
  zoom?: number;
  /** Optional max height for vertical scrolling (fits by width, scrolls vertically). */
  maxHeight?: string;
}

/**
 * Renders any 210mm A4 document at its natural width, fits by width via
 * ResizeObserver, allows vertical scrolling, and preserves crisp 1px borders.
 */
const A4Preview: React.FC<A4PreviewProps> = ({
  children,
  zoom = 100,
  maxHeight,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [fitScale, setFitScale] = useState<number>(1);
  const [contentHeight, setContentHeight] = useState<number>(A4_MIN_HEIGHT_PX);

  useEffect(() => {
    const viewport = viewportRef.current;
    const sheet = sheetRef.current;
    if (!viewport || !sheet) return;

    const updateDimensions = () => {
      // Subtract 4px so 1px black outer border on left & right never clips
      const availableWidth = Math.max(240, viewport.clientWidth - 4);
      setFitScale(Math.min(1, availableWidth / A4_WIDTH_PX));
      const measuredHeight = sheet.scrollHeight || sheet.offsetHeight || A4_MIN_HEIGHT_PX;
      setContentHeight(Math.max(measuredHeight, A4_MIN_HEIGHT_PX));
    };

    updateDimensions();

    const observer = new ResizeObserver(updateDimensions);
    observer.observe(viewport);
    observer.observe(sheet);

    return () => observer.disconnect();
  }, [children]);

  const effectiveScale = fitScale * (zoom / 100);

  return (
    <div
      ref={viewportRef}
      className="a4-preview-viewport"
      style={{
        width: "100%",
        maxHeight: maxHeight || undefined,
        overflowY: maxHeight ? "auto" : "visible",
        overflowX: zoom > 100 ? "auto" : "hidden",
        display: "flex",
        justifyContent: zoom > 100 ? "flex-start" : "center",
        padding: "2px",
        boxSizing: "border-box",
      }}
    >
      <div
        className="a4-preview-stage"
        style={{
          width: `${Math.ceil(A4_WIDTH_PX * effectiveScale) + 2}px`,
          height: `${Math.ceil(contentHeight * effectiveScale) + 2}px`,
          position: "relative",
          flexShrink: 0,
        }}
      >
        <div
          ref={sheetRef}
          className="a4-preview-sheet"
          style={{
            width: `${A4_WIDTH_PX}px`,
            transform: `scale(${effectiveScale})`,
            transformOrigin: "top left",
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
};

export default A4Preview;
