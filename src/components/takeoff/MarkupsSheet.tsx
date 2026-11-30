"use client";

import { captionFor } from "@/takeoff/format";
import type { Markup, PageScale } from "@/takeoff/types";
import { useMemo, useState } from "react";

type SortKey = "label" | "page" | "author" | "createdAt" | "status" | "comment" | "measure";

const COLUMNS: { key: SortKey; label: string }[] = [
  { key: "label", label: "Subject" },
  { key: "page", label: "Page" },
  { key: "author", label: "Author" },
  { key: "createdAt", label: "Date" },
  { key: "status", label: "Status" },
  { key: "comment", label: "Comment" },
  { key: "measure", label: "Measurement" },
];

export function MarkupsSheet({
  markups,
  scales,
  selectedId,
  onOpen,
}: {
  markups: Markup[];
  scales: Record<number, PageScale>;
  selectedId: string | null;
  onOpen: (markup: Markup) => void;
}) {
  const [sortKey, setSortKey] = useState<SortKey>("createdAt");
  const [descending, setDescending] = useState(true);
  const [filter, setFilter] = useState("");

  const rows = useMemo(() => {
    const query = filter.trim().toLowerCase();
    const visible = markups.filter((markup) => {
      if (!query) return true;
      return [markup.label, markup.author, markup.comment, markup.status, markup.kind]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(query);
    });
    const direction = descending ? -1 : 1;
    return [...visible].sort((a, b) => direction * compare(a, b, sortKey, scales));
  }, [descending, filter, markups, scales, sortKey]);

  function sortBy(key: SortKey) {
    if (key === sortKey) setDescending((current) => !current);
    else {
      setSortKey(key);
      setDescending(key === "createdAt" || key === "page");
    }
  }

  return (
    <div className="flex h-44 shrink-0 flex-col border-t border-black/40 bg-white" data-testid="plan-markups-list">
      <div className="flex items-center gap-2 border-b border-[var(--border)] px-2 py-1">
        <p className="text-xs font-semibold">Markups List</p>
        <input
          className="field-control h-7 max-w-xs py-1 text-xs"
          placeholder="Filter by subject"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
        <span className="ml-auto text-[11px] text-[var(--muted)]">
          {rows.length} of {markups.length}
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 bg-[#f4f7fa]">
            <tr>
              {COLUMNS.map((column) => (
                <th key={column.key} className="whitespace-nowrap px-2 py-1 font-semibold">
                  <button type="button" className="hover:underline" onClick={() => sortBy(column.key)}>
                    {column.label}
                    {sortKey === column.key ? (descending ? " ↓" : " ↑") : ""}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={COLUMNS.length} className="px-2 py-3 text-[var(--muted)]">
                  Markups and measurements land here as you place them.
                </td>
              </tr>
            ) : (
              rows.map((markup) => (
                <tr
                  key={markup.id}
                  className={markup.id === selectedId ? "bg-[#e7f0ff]" : "hover:bg-[#f7f9fb]"}
                >
                  <td className="px-2 py-1">
                    <button type="button" className="flex items-center gap-1 text-left" onClick={() => onOpen(markup)}>
                      <span className="inline-block h-2 w-2 rounded-full" style={{ background: markup.color }} />
                      <span className="max-w-40 truncate">{markup.label}</span>
                    </button>
                  </td>
                  <td className="px-2 py-1">{markup.page}</td>
                  <td className="max-w-28 truncate px-2 py-1">{markup.author ?? ""}</td>
                  <td className="whitespace-nowrap px-2 py-1">
                    {markup.createdAt ? new Date(markup.createdAt).toLocaleString() : ""}
                  </td>
                  <td className="px-2 py-1">{markup.status ?? ""}</td>
                  <td className="max-w-64 truncate px-2 py-1">{markup.comment ?? ""}</td>
                  <td className="whitespace-nowrap px-2 py-1">{captionFor(markup, scales[markup.page]) ?? ""}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function compare(a: Markup, b: Markup, key: SortKey, scales: Record<number, PageScale>): number {
  const left = sortValue(a, key, scales);
  const right = sortValue(b, key, scales);
  if (typeof left === "number" && typeof right === "number") return left - right;
  return String(left).localeCompare(String(right));
}

function sortValue(markup: Markup, key: SortKey, scales: Record<number, PageScale>): string | number {
  switch (key) {
    case "page":
      return markup.page;
    case "createdAt":
      return markup.createdAt ?? "";
    case "author":
      return markup.author ?? "";
    case "status":
      return markup.status ?? "";
    case "comment":
      return markup.comment ?? "";
    case "measure":
      return captionFor(markup, scales[markup.page]) ?? "";
    default:
      return markup.label;
  }
}
