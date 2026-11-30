"use client";

import type { ReactNode } from "react";
import { captionFor } from "@/takeoff/format";
import {
  arrowHead,
  cloudPolyline,
  labelBox,
  pointsToAttribute,
  readSignature,
  rectFromPoints,
  signatureStrokesInBox,
} from "@/takeoff/geometry";
import { isReviewStamp, type Markup, type PageScale, type Point } from "@/takeoff/types";

export function MarkupGraphics({
  markups,
  scales,
  draft,
  guide,
  selectedId,
  preview,
  zoom,
}: {
  markups: Markup[];
  scales: Record<number, PageScale>;
  draft: Markup | null;
  guide: Point[] | null;
  selectedId: string | null;
  preview: { id: string; points: Point[] } | null;
  zoom: number;
}) {
  const handle = 4 / Math.max(zoom, 0.2);
  return (
    <>
      {markups.map((markup) => {
        const drawn =
          preview && preview.id === markup.id ? { ...markup, points: preview.points } : markup;
        return (
          <MarkupShape
            key={markup.id}
            markup={drawn}
            caption={captionFor(drawn, scales[drawn.page])}
            selected={markup.id === selectedId}
            handle={handle}
          />
        );
      })}
      {draft ? (
        <MarkupShape markup={draft} caption={captionFor(draft, scales[draft.page])} selected={false} handle={0} dashed />
      ) : null}
      {guide && guide.length >= 1 ? (
        <polyline
          points={pointsToAttribute(guide)}
          fill="none"
          stroke="#0f2744"
          strokeWidth={1.5}
          strokeDasharray="5 4"
        />
      ) : null}
    </>
  );
}

function MarkupShape({
  markup,
  caption,
  selected,
  handle,
  dashed = false,
}: {
  markup: Markup;
  caption: string | null;
  selected: boolean;
  handle: number;
  dashed?: boolean;
}) {
  const dash = dashed ? "6 4" : undefined;
  const common = {
    stroke: markup.color,
    strokeWidth: markup.strokeWidth,
    strokeDasharray: dash,
    strokeLinejoin: "round" as const,
    strokeLinecap: "round" as const,
    fill: "none",
  };

  let body: ReactNode = null;
  if (
    (markup.kind === "rect" || markup.kind === "highlight") &&
    markup.points.length >= 2
  ) {
    const box = rectFromPoints(markup.points[0], markup.points[1]);
    body = (
      <rect
        x={box.x}
        y={box.y}
        width={box.w}
        height={box.h}
        {...common}
        fill={markup.kind === "highlight" ? "#facc15" : "none"}
        fillOpacity={markup.kind === "highlight" ? 0.4 : 0}
        stroke={markup.kind === "highlight" ? "#ca8a04" : markup.color}
      />
    );
  } else if (markup.kind === "ellipse" && markup.points.length >= 2) {
    const box = rectFromPoints(markup.points[0], markup.points[1]);
    body = (
      <ellipse
        cx={box.x + box.w / 2}
        cy={box.y + box.h / 2}
        rx={Math.max(0.5, box.w / 2)}
        ry={Math.max(0.5, box.h / 2)}
        {...common}
      />
    );
  } else if (markup.kind === "cloud" && markup.points.length >= 2) {
    const cloud = cloudPolyline(markup.points[0], markup.points[1]);
    body = <polyline points={pointsToAttribute(cloud)} {...common} />;
  } else if (markup.kind === "area" || markup.kind === "perimeter") {
    body = (
      <polygon
        points={pointsToAttribute(markup.points)}
        {...common}
        fill={markup.kind === "area" ? markup.color : "none"}
        fillOpacity={markup.kind === "area" ? 0.14 : 0}
      />
    );
  } else if ((markup.kind === "date" || markup.kind === "name") && markup.points[0]) {
    body = (
      <g>
        <text
          x={markup.points[0].x}
          y={markup.points[0].y}
          fill={markup.color}
          fontSize={14}
          fontFamily={markup.kind === "name" ? "Georgia, 'Times New Roman', serif" : "ui-sans-serif, system-ui, sans-serif"}
          fontStyle={markup.kind === "name" ? "italic" : "normal"}
        >
          {markup.text ?? markup.label}
        </text>
        {markup.kind === "date" && markup.author ? (
          <text
            x={markup.points[0].x}
            y={markup.points[0].y + 15}
            fill={markup.color}
            fontSize={10}
            fontFamily="ui-sans-serif, system-ui, sans-serif"
          >
            {markup.author}
          </text>
        ) : null}
      </g>
    );
  } else if (markup.kind === "signature" && markup.points.length >= 2) {
    const box = rectFromPoints(markup.points[0], markup.points[1]);
    const strokes = signatureStrokesInBox(readSignature(markup.text), markup.points[0], markup.points[1]);
    body = (
      <g>
        {strokes.map((stroke, index) => (
          <polyline
            key={`${markup.id}-sign-${index}`}
            points={pointsToAttribute(stroke)}
            fill="none"
            stroke={markup.color}
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
        <text
          x={box.x}
          y={box.y + box.h + 12}
          fill={markup.color}
          fontSize={10}
          fontFamily="ui-sans-serif, system-ui, sans-serif"
        >
          {markup.author || "Signed"}
          {markup.createdAt ? ` · ${markup.createdAt.slice(0, 10)}` : ""}
        </text>
      </g>
    );
  } else if (markup.kind === "text" && markup.points[0]) {
    const phrase = markup.text ?? markup.label;
    const box = isReviewStamp(markup.text) ? labelBox(markup) : null;
    body = (
      <g>
        {box ? (
          <rect
            x={box.x}
            y={box.y}
            width={box.w}
            height={box.h}
            rx={3}
            fill="#ffffff"
            stroke={markup.color}
            strokeWidth={1.6}
          />
        ) : null}
        <text
          x={markup.points[0].x + (box ? 6 : 0)}
          y={markup.points[0].y}
          fill={markup.color}
          fontSize={box ? 12 : 14}
          fontWeight={box ? 700 : 400}
          fontFamily="ui-sans-serif, system-ui, sans-serif"
        >
          {phrase}
        </text>
      </g>
    );
  } else if (markup.kind === "count") {
    body = (
      <>
        {markup.points.map((point, index) => (
          <g key={`${markup.id}-${index}`}>
            <circle
              cx={point.x}
              cy={point.y}
              r={9}
              fill="#fff"
              stroke={markup.color}
              strokeWidth={1.6}
            />
            <text
              x={point.x}
              y={point.y + 3}
              textAnchor="middle"
              fill={markup.color}
              fontSize={9}
              fontFamily="ui-sans-serif, system-ui, sans-serif"
            >
              {index + 1}
            </text>
          </g>
        ))}
      </>
    );
  } else if (markup.kind === "callout" && markup.points.length >= 2) {
    const head = arrowHead(markup.points[1], markup.points[0], 12);
    body = (
      <>
        <line
          x1={markup.points[0].x}
          y1={markup.points[0].y}
          x2={markup.points[1].x}
          y2={markup.points[1].y}
          {...common}
        />
        <polyline points={pointsToAttribute([head[1], head[0], head[2]])} {...common} />
        <text
          x={markup.points[1].x + 6}
          y={markup.points[1].y}
          fill={markup.color}
          fontSize={13}
          fontFamily="ui-sans-serif, system-ui, sans-serif"
        >
          {markup.text ?? markup.label}
        </text>
      </>
    );
  } else if (markup.points.length >= 2) {
    const head =
      markup.kind === "arrow"
        ? arrowHead(markup.points[markup.points.length - 2], markup.points[markup.points.length - 1], 12)
        : null;
    body = (
      <>
        <polyline points={pointsToAttribute(markup.points)} {...common} />
        {head ? (
          <polyline points={pointsToAttribute([head[1], head[0], head[2]])} {...common} />
        ) : null}
      </>
    );
  }

  const anchor = labelAnchor(markup);
  const showHandles =
    selected &&
    handle > 0 &&
    markup.kind !== "ink" &&
    markup.kind !== "count" &&
    markup.kind !== "date" &&
    markup.kind !== "name" &&
    markup.kind !== "signature";

  return (
    <g>
      {body}
      {caption && anchor ? (
        <text
          x={anchor.x + 6}
          y={anchor.y - 6}
          fill={markup.color}
          stroke="#ffffff"
          strokeWidth={3}
          paintOrder="stroke"
          fontSize={12}
          fontFamily="ui-sans-serif, system-ui, sans-serif"
        >
          {caption}
        </text>
      ) : null}
      {showHandles
        ? markup.points.map((point, index) => (
            <rect
              key={`${markup.id}-h-${index}`}
              x={point.x - handle}
              y={point.y - handle}
              width={handle * 2}
              height={handle * 2}
              fill="#fff"
              stroke={markup.color}
              strokeWidth={1}
            />
          ))
        : null}
    </g>
  );
}

function labelAnchor(markup: Markup): Point | null {
  if (markup.kind === "text" || markup.kind === "callout" || markup.kind === "count" || markup.kind === "date" || markup.kind === "name" || markup.kind === "signature") return null;
  if (
    (markup.kind === "rect" ||
      markup.kind === "ellipse" ||
      markup.kind === "cloud" ||
      markup.kind === "highlight" ||
      markup.kind === "area") &&
    markup.points.length >= 2
  ) {
    const box = rectFromPoints(markup.points[0], markup.points[1]);
    if (markup.kind === "area") return markup.points[0];
    return { x: box.x, y: box.y };
  }
  return markup.points[markup.points.length - 1] ?? null;
}
