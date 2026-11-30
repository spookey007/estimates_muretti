"use client";

import { pointsToAttribute } from "@/takeoff/geometry";
import type { Point } from "@/takeoff/types";
import { useEffect, useRef } from "react";

export function SignaturePad({
  strokes,
  onChange,
}: {
  strokes: Point[][];
  onChange: (strokes: Point[][]) => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const drawing = useRef(false);
  const strokesRef = useRef(strokes);

  function at(event: React.PointerEvent): Point | null {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return null;
    return {
      x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
    };
  }

  useEffect(() => {
    strokesRef.current = strokes;
  }, [strokes]);

  return (
    <div className="space-y-2">
      <svg
        ref={svgRef}
        viewBox="0 0 1 1"
        className="h-24 w-full cursor-crosshair rounded-md border border-[var(--border)] bg-white touch-none"
        onPointerDown={(event) => {
          const point = at(event);
          if (!point) return;
          drawing.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
          const next = [...strokesRef.current, [point]];
          strokesRef.current = next;
          onChange(next);
        }}
        onPointerMove={(event) => {
          if (!drawing.current) return;
          const point = at(event);
          const current = strokesRef.current;
          if (!point || current.length === 0) return;
          const next = current.map((stroke, index) =>
            index === current.length - 1 ? [...stroke, point] : stroke,
          );
          strokesRef.current = next;
          onChange(next);
        }}
        onPointerUp={(event) => {
          drawing.current = false;
          try {
            event.currentTarget.releasePointerCapture(event.pointerId);
          } catch {
            // The pad only captures while the pen is down.
          }
        }}
      >
        {strokes.map((stroke, index) => (
          <polyline
            key={index}
            points={pointsToAttribute(stroke)}
            fill="none"
            stroke="#111827"
            strokeWidth={0.02}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </svg>
      <button
        type="button"
        className="btn-secondary w-full py-1.5 text-xs"
        onClick={() => {
          strokesRef.current = [];
          onChange([]);
        }}
      >
        Clear signature
      </button>
    </div>
  );
}
