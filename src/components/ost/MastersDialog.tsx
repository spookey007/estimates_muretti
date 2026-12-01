"use client";

import { CompactInput, FieldSection, Modal, Pager, Tabs, usePage } from "@/components/ost/bits";
import { Icon } from "@/components/ost/icons";
import { newId } from "@/ost/project";
import { useOst } from "@/ost/store";
import { useState } from "react";

type Tab = "employees" | "statuses" | "types" | "layers" | "options";

export function MastersDialog({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("employees");
  const employees = useOst((state) => state.employees);
  const statuses = useOst((state) => state.statuses);
  const types = useOst((state) => state.conditionTypes);
  const layers = useOst((state) => state.defaultLayers);
  const options = useOst((state) => state.options);
  const setEmployees = useOst((state) => state.setEmployees);
  const setStatuses = useOst((state) => state.setStatuses);
  const setTypes = useOst((state) => state.setConditionTypes);
  const setLayers = useOst((state) => state.setDefaultLayers);
  const setOptions = useOst((state) => state.setOptions);

  return (
    <Modal title="Masters and options" subtitle="These lists are shared by every bid. Job status lock stops takeoff edits." onClose={onClose} wide>
      <Tabs
        value={tab}
        onChange={(id) => setTab(id as Tab)}
        tabs={[
          { id: "employees", label: "Employees" },
          { id: "statuses", label: "Statuses" },
          { id: "types", label: "Types" },
          { id: "layers", label: "Layers" },
          { id: "options", label: "Options" },
        ]}
      />
      {tab === "employees" ? (
        <Rows
          rows={employees}
          columns={["name", "title"]}
          onChange={setEmployees}
          blank={() => ({ id: newId(), name: "Estimator", title: "" })}
        />
      ) : null}
      {tab === "statuses" ? (
        <div className="space-y-2">
          {statuses.map((status) => (
            <div key={status.id} className="grid grid-cols-[1fr_auto_auto] items-center gap-2">
              <CompactInput
                value={status.name}
                maxLength={50}
                onChange={(event) => setStatuses(statuses.map((item) => item.id === status.id ? { ...item, name: event.target.value } : item))}
              />
              <label className="flex items-center gap-1 text-xs">
                <input
                  type="checkbox"
                  checked={status.locked}
                  onChange={(event) => setStatuses(statuses.map((item) => item.id === status.id ? { ...item, locked: event.target.checked } : item))}
                />
                Locked
              </label>
              <button type="button" className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#9f1239] hover:bg-[#fff1f2]" aria-label="Remove status" title="Remove status" onClick={() => setStatuses(statuses.filter((item) => item.id !== status.id))}><Icon name="trash" /></button>
            </div>
          ))}
          <button type="button" className="btn-secondary text-xs" onClick={() => setStatuses(statuses.concat({ id: newId(), name: "New status", locked: false }))}>Add status</button>
        </div>
      ) : null}
      {tab === "types" ? (
        <Rows
          rows={types}
          columns={["name"]}
          onChange={setTypes}
          blank={() => ({ id: newId(), name: "New type" })}
        />
      ) : null}
      {tab === "layers" ? (
        <div className="space-y-2">
          <p className="text-xs text-[#5c6f82]">New bids start with these layer names. Existing bids keep the layers they already have.</p>
          {layers.map((layer) => (
            <div key={layer.id} className="grid grid-cols-[1fr_5rem_auto] items-center gap-2">
              <CompactInput
                value={layer.name}
                onChange={(event) => setLayers(layers.map((item) => item.id === layer.id ? { ...item, name: event.target.value } : item))}
              />
              <input
                type="color"
                value={layer.color}
                onChange={(event) => setLayers(layers.map((item) => item.id === layer.id ? { ...item, color: event.target.value } : item))}
                className="h-8 w-full"
              />
              <button type="button" className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#9f1239] hover:bg-[#fff1f2]" aria-label="Remove layer" title="Remove layer" onClick={() => setLayers(layers.filter((item) => item.id !== layer.id))}><Icon name="trash" /></button>
            </div>
          ))}
          <button type="button" className="btn-secondary text-xs" onClick={() => setLayers(layers.concat({ id: newId(), name: "New layer", color: "#2563eb" }))}>Add layer</button>
        </div>
      ) : null}
      {tab === "options" ? (
        <FieldSection title="Drawing" hint="Snap 15° keeps segments on the clock. Hold Shift to use the shift angle. Zero means freehand.">
          <label className="space-y-1 text-xs font-semibold text-[#5c6f82]">
            Snap angle (degrees)
            <CompactInput type="number" value={options.snapAngle} onChange={(event) => setOptions({ ...options, snapAngle: Number(event.target.value) || 0 })} />
          </label>
          <label className="space-y-1 text-xs font-semibold text-[#5c6f82]">
            Shift snap angle
            <CompactInput type="number" value={options.snapAngleShift} onChange={(event) => setOptions({ ...options, snapAngleShift: Number(event.target.value) || 0 })} />
          </label>
          <label className="flex items-center gap-2 text-xs font-semibold text-[#5c6f82]">
            <input type="checkbox" checked={options.showRightAngle} onChange={(event) => setOptions({ ...options, showRightAngle: event.target.checked })} />
            Show right-angle indicator
          </label>
          <label className="space-y-1 text-xs font-semibold text-[#5c6f82]">
            Annotation color
            <input type="color" value={options.annotationColor} onChange={(event) => setOptions({ ...options, annotationColor: event.target.value })} className="h-8 w-full" />
          </label>
          <label className="space-y-1 text-xs font-semibold text-[#5c6f82]">
            Default units for a new bid
            <select
              className="field-control"
              value={options.unitSystem}
              onChange={(event) => setOptions({ ...options, unitSystem: event.target.value === "metric" ? "metric" : "imperial" })}
            >
              <option value="imperial">Imperial</option>
              <option value="metric">Metric</option>
            </select>
          </label>
        </FieldSection>
      ) : null}
    </Modal>
  );
}

function Rows<T extends { id: string }>({
  rows,
  columns,
  onChange,
  blank,
}: {
  rows: T[];
  columns: (keyof T & string)[];
  onChange: (rows: T[]) => void;
  blank: () => T;
}) {
  const pager = usePage(rows, 8);
  return (
    <div>
      <div className="overflow-x-auto rounded-lg border border-[#e1e7ee]">
        <table className="w-full min-w-[20rem] text-left text-sm">
          <thead className="bg-[#f4f7fa] text-[11px] uppercase tracking-wide text-[#5c6f82]">
            <tr>
              {columns.map((column) => <th key={column} className="px-2 py-2 font-semibold capitalize">{column}</th>)}
              <th className="px-2 py-2" />
            </tr>
          </thead>
          <tbody>
            {pager.slice.map((row) => (
              <tr key={row.id} className="border-t border-[#eef2f6]">
                {columns.map((column) => (
                  <td key={column} className="px-2 py-1.5">
                    <CompactInput
                      value={String(row[column] ?? "")}
                      onChange={(event) => onChange(rows.map((item) => item.id === row.id ? { ...item, [column]: event.target.value } : item))}
                    />
                  </td>
                ))}
                <td className="px-2 py-1.5 text-right">
                  <button type="button" className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#9f1239] hover:bg-[#fff1f2]" aria-label="Remove" title="Remove" onClick={() => onChange(rows.filter((item) => item.id !== row.id))}><Icon name="trash" /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager page={pager.page} pages={pager.pages} from={pager.from} to={pager.to} total={pager.total} onPage={pager.setPage} />
      <button type="button" className="btn-secondary mt-3 text-xs" onClick={() => onChange(rows.concat(blank()))}>Add</button>
    </div>
  );
}
