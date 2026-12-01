"use client";

import { CompactInput, CompactSelect, FieldSection, Modal, Pager, Tabs, usePage } from "@/components/ost/bits";
import { Icon } from "@/components/ost/icons";
import { blankPage, newId, scaleChoices } from "@/ost/project";
import { canAddArea, useOst } from "@/ost/store";
import type { Bid, PageScale, ScaleStyle, TypicalMode } from "@/ost/types";
import { useState } from "react";

export function CoverSheetDialog({ bid, onClose }: { bid: Bid; onClose: () => void }) {
  const updateBid = useOst((state) => state.updateBid);
  const employees = useOst((state) => state.employees);
  const statuses = useOst((state) => state.statuses);
  const [tab, setTab] = useState("job");
  const sheetPage = usePage(bid.pages, 4);
  const [job, setJob] = useState({
    name: bid.name,
    jobNo: bid.jobNo,
    estimator: bid.estimator,
    estimatorId: bid.estimatorId,
    statusId: bid.statusId,
    excelSheet: bid.excelSheet,
    client: bid.client,
    location: bid.location,
    bidDate: bid.bidDate,
    dueDate: bid.dueDate,
    notes: bid.notes,
    currency: bid.currency,
    markupPercent: String(bid.markupPercent),
    decimals: String(bid.decimals),
    unitSystem: bid.unitSystem,
  });

  const saveJob = () => {
    updateBid(bid.id, (next) => {
      next.name = job.name.trim() || "Untitled bid";
      next.jobNo = job.jobNo;
      next.estimator = job.estimator;
      next.estimatorId = job.estimatorId;
      next.statusId = job.statusId;
      next.excelSheet = job.excelSheet;
      next.client = job.client;
      next.location = job.location;
      next.bidDate = job.bidDate;
      next.dueDate = job.dueDate;
      next.notes = job.notes;
      next.currency = job.currency || "USD";
      next.markupPercent = Number(job.markupPercent) || 0;
      next.decimals = Math.max(0, Math.min(4, Number(job.decimals) || 0));
      next.unitSystem = job.unitSystem;
    });
    onClose();
  };

  return (
    <Modal title="Cover sheet" subtitle={bid.name} onClose={onClose} wide>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "job", label: "Job" },
          { id: "pages", label: "Pages" },
          { id: "areas", label: "Areas" },
          { id: "typicals", label: "Typicals" },
        ]}
      />
      {tab === "job" ? (
        <div className="space-y-3">
          <FieldSection title="Job">
          <Field label="Bid name" value={job.name} onChange={(name) => setJob({ ...job, name })} />
          <Field label="Job number" value={job.jobNo} onChange={(jobNo) => setJob({ ...job, jobNo })} />
          <Field label="Client" value={job.client} onChange={(client) => setJob({ ...job, client })} />
          <Field label="Location" value={job.location} onChange={(location) => setJob({ ...job, location })} />
          </FieldSection>
          <FieldSection title="People">
          <Field label="Estimator" value={job.estimator} onChange={(estimator) => setJob({ ...job, estimator, estimatorId: "" })} />
          <label className="space-y-1 text-xs font-semibold text-[#5c6f82]">
            Estimator list
            <CompactSelect
              value={job.estimatorId}
              onChange={(event) => {
                const employee = employees.find((item) => item.id === event.target.value);
                setJob({ ...job, estimatorId: event.target.value, estimator: employee?.name ?? job.estimator });
              }}
            >
              <option value="">Type a name, or pick a master</option>
              {employees.map((employee) => (
                <option key={employee.id} value={employee.id}>{employee.name}</option>
              ))}
            </CompactSelect>
          </label>
          <label className="space-y-1 text-xs font-semibold text-[#5c6f82]">
            Job status
            <CompactSelect value={job.statusId} onChange={(event) => setJob({ ...job, statusId: event.target.value })}>
              <option value="">No status</option>
              {statuses.map((status) => (
                <option key={status.id} value={status.id}>{status.name}{status.locked ? " · locked" : ""}</option>
              ))}
            </CompactSelect>
          </label>
          </FieldSection>
          <FieldSection title="Schedule and money">
          <Field label="Excel sheet" value={job.excelSheet} onChange={(excelSheet) => setJob({ ...job, excelSheet })} />
          <label className="space-y-1 text-xs font-semibold text-[#5c6f82]">
            Units
            <CompactSelect value={job.unitSystem} onChange={(event) => setJob({ ...job, unitSystem: event.target.value as Bid["unitSystem"] })}>
              <option value="imperial">Imperial (feet)</option>
              <option value="metric">Metric (meters)</option>
            </CompactSelect>
          </label>
          <Field label="Bid date" value={job.bidDate} onChange={(bidDate) => setJob({ ...job, bidDate })} type="date" />
          <Field label="Due date" value={job.dueDate} onChange={(dueDate) => setJob({ ...job, dueDate })} type="date" />
          <Field label="Currency" value={job.currency} onChange={(currency) => setJob({ ...job, currency })} />
          <Field label="Job markup %" value={job.markupPercent} onChange={(markupPercent) => setJob({ ...job, markupPercent })} />
          <Field label="Quantity decimals" value={job.decimals} onChange={(decimals) => setJob({ ...job, decimals })} />
          </FieldSection>
          <label className="space-y-1 text-xs font-semibold text-[#5c6f82] sm:col-span-2">
            Notes
            <textarea value={job.notes} onChange={(event) => setJob({ ...job, notes: event.target.value })} className="field-control min-h-20" />
          </label>
          <div className="sm:col-span-2 flex justify-end">
            <button type="button" className="btn-primary text-xs" onClick={saveJob}>Save cover sheet</button>
          </div>
        </div>
      ) : null}
      {tab === "pages" ? (
        <div className="space-y-2">
          {sheetPage.slice.map((page) => (
            <div key={page.id} className="grid gap-2 rounded border border-[#e1e7ee] p-2 sm:grid-cols-[1fr_6rem_1fr_auto]">
              <CompactInput
                value={page.name}
                onChange={(event) => updateBid(bid.id, (next) => {
                  const target = next.pages.find((item) => item.id === page.id);
                  if (target) target.name = event.target.value;
                })}
              />
              <CompactInput
                value={page.sheet}
                onChange={(event) => updateBid(bid.id, (next) => {
                  const target = next.pages.find((item) => item.id === page.id);
                  if (target) target.sheet = event.target.value;
                })}
              />
              <span className="self-center text-xs text-[#5c6f82]">
                {page.scale.label} {page.scale.verified ? "· verified" : "· unverified"}
              </span>
              <button
                type="button"
                className="inline-flex h-8 w-8 items-center justify-center self-center rounded-md text-[#9f1239] hover:bg-[#fff1f2]"
                aria-label="Remove sheet"
                title="Remove sheet"
                onClick={() => updateBid(bid.id, (next) => {
                  if (next.pages.length === 1) return;
                  next.pages = next.pages.filter((item) => item.id !== page.id);
                })}
              >
                <Icon name="trash" />
              </button>
              <ScaleEditor
                scale={page.scale}
                onChange={(scale) => updateBid(bid.id, (next) => {
                  const target = next.pages.find((item) => item.id === page.id);
                  if (target) target.scale = scale;
                })}
              />
              <div className="grid gap-2 sm:col-span-4 sm:grid-cols-[1fr_6rem]">
                <CompactInput
                  value={page.folder}
                  placeholder="Folder"
                  onChange={(event) => updateBid(bid.id, (next) => {
                    const target = next.pages.find((item) => item.id === page.id);
                    if (target) target.folder = event.target.value;
                  })}
                />
                <CompactInput
                  type="number"
                  min={1}
                  value={page.repeats || 1}
                  title="Repeating page count"
                  onChange={(event) => updateBid(bid.id, (next) => {
                    const target = next.pages.find((item) => item.id === page.id);
                    if (target) target.repeats = Math.max(1, Number(event.target.value) || 1);
                  })}
                />
              </div>
              {bid.areas.length ? (
                <div className="flex flex-wrap gap-2 sm:col-span-4 text-xs">
                  <span className="text-[#5c6f82]">Repeat in areas</span>
                  {bid.areas.map((area) => {
                    const count = page.repeatAreaIds.filter((id) => id === area.id).length;
                    return (
                      <button
                        key={area.id}
                        type="button"
                        className={`rounded border px-2 py-0.5 ${count ? "border-[#1e4d7b] bg-[#e8f1fb]" : "border-[#c5d0db]"}`}
                        onClick={() => updateBid(bid.id, (next) => {
                          const target = next.pages.find((item) => item.id === page.id);
                          if (!target) return;
                          const index = target.repeatAreaIds.indexOf(area.id);
                          if (index >= 0) target.repeatAreaIds.splice(index, 1);
                          else target.repeatAreaIds.push(area.id);
                        })}
                      >
                        {area.name}{count ? ` ×${count}` : ""}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ))}
          <button
            type="button"
            className="btn-secondary text-xs"
            onClick={() => updateBid(bid.id, (next) => next.pages.push(blankPage(next.unitSystem, next.pages.length + 1)))}
          >
            Add blank sheet
          </button>
          <Pager page={sheetPage.page} pages={sheetPage.pages} from={sheetPage.from} to={sheetPage.to} total={sheetPage.total} onPage={sheetPage.setPage} />
        </div>
      ) : null}
      {tab === "areas" ? <AreasEditor bid={bid} /> : null}
      {tab === "typicals" ? <TypicalsEditor bid={bid} /> : null}
    </Modal>
  );
}

function Field({ label, value, onChange, type = "text" }: { label: string; value: string; onChange: (value: string) => void; type?: string }) {
  return (
    <label className="space-y-1 text-xs font-semibold text-[#5c6f82]">
      {label}
      <CompactInput type={type} value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function ScaleEditor({
  scale,
  onChange,
}: {
  scale: PageScale;
  onChange: (scale: PageScale) => void;
}) {
  const choices = scaleChoices(scale.style);
  return (
    <div className="sm:col-span-4 flex flex-wrap items-center gap-2">
      <CompactSelect
        value={scale.style}
        onChange={(event) => {
          const style = event.target.value as ScaleStyle;
          const first = scaleChoices(style)[0];
          onChange({ ...scale, style, label: first.label, pointsPerUnit: first.pointsPerUnit, verified: false });
        }}
      >
        <option value="architectural">Architectural</option>
        <option value="civil">Civil</option>
        <option value="metric">Metric</option>
      </CompactSelect>
      <CompactSelect
        value={scale.label}
        onChange={(event) => {
          const choice = choices.find((item) => item.label === event.target.value);
          if (!choice) return;
          onChange({ ...scale, label: choice.label, pointsPerUnit: choice.pointsPerUnit, verified: false });
        }}
      >
        {choices.map((choice) => (
          <option key={choice.label}>{choice.label}</option>
        ))}
      </CompactSelect>
      <button type="button" className="text-xs font-semibold text-[#1e4d7b]" onClick={() => onChange({ ...scale, verified: true })}>
        Mark verified
      </button>
    </div>
  );
}

function AreasEditor({ bid }: { bid: Bid }) {
  const updateBid = useOst((state) => state.updateBid);
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState("");
  return (
    <div className="space-y-2">
      <p className="text-xs text-[#5c6f82]">Up to three levels, such as building, floor, and room. Takeoff is assigned to one area.</p>
      {bid.areas.map((area) => (
        <div key={area.id} className="flex items-center justify-between gap-2 text-sm">
          <span>{"· ".repeat(area.parentId ? 1 + (bid.areas.find((item) => item.id === area.parentId)?.parentId ? 1 : 0) : 0)}{area.name}</span>
          <button type="button" className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#9f1239] hover:bg-[#fff1f2]" aria-label="Delete area" title="Delete area" onClick={() => updateBid(bid.id, (next) => {
            const drop = new Set<string>();
            const walk = (id: string) => {
              drop.add(id);
              next.areas.filter((item) => item.parentId === id).forEach((item) => walk(item.id));
            };
            walk(area.id);
            next.areas = next.areas.filter((item) => !drop.has(item.id));
          })}><Icon name="trash" /></button>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <CompactInput value={name} placeholder="Area name" onChange={(event) => setName(event.target.value)} />
        <CompactSelect value={parentId} onChange={(event) => setParentId(event.target.value)}>
          <option value="">Top level</option>
          {bid.areas.filter((area) => canAddArea(bid, area.id)).map((area) => (
            <option key={area.id} value={area.id}>{area.name}</option>
          ))}
        </CompactSelect>
        <button
          type="button"
          className="btn-secondary text-xs"
          onClick={() => {
            if (!name.trim() || !canAddArea(bid, parentId || null)) return;
            updateBid(bid.id, (next) => {
              next.areas.push({ id: newId(), name: name.trim(), parentId: parentId || null });
            });
            setName("");
          }}
        >
          Add area
        </button>
      </div>
    </div>
  );
}

function TypicalsEditor({ bid }: { bid: Bid }) {
  const updateBid = useOst((state) => state.updateBid);
  const [name, setName] = useState("");
  const setMode = (typicals: TypicalMode) => {
    if (typicals === "areas" && bid.typicalGroups.length) return;
    if (typicals === "groups" && bid.typicalAreas.length) return;
    updateBid(bid.id, (next) => {
      next.typicals = typicals;
    });
  };
  return (
    <div className="space-y-3">
      <label className="space-y-1 text-xs font-semibold text-[#5c6f82]">
        Typicals
        <CompactSelect value={bid.typicals} onChange={(event) => setMode(event.target.value as TypicalMode)}>
          <option value="none">None</option>
          <option value="areas">Typical areas</option>
          <option value="groups">Typical groups</option>
        </CompactSelect>
      </label>
      <p className="text-xs text-[#5c6f82]">
        A bid uses typical areas or typical groups, not both. Typical areas are height-specific unit types and a count per bid area. Typical groups are a frame drawn once and markers placed wherever it repeats.
      </p>
      {bid.typicals === "areas" ? (
        <>
          <div className="flex gap-2">
            <CompactInput value={name} placeholder="Unit name" onChange={(event) => setName(event.target.value)} />
            <button type="button" className="btn-secondary text-xs" onClick={() => {
              if (!name.trim()) return;
              updateBid(bid.id, (next) => {
                next.typicalAreas.push({ id: newId(), name: name.trim(), counts: {} });
              });
              setName("");
            }}>Add typical area</button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr>
                  <th className="px-1 py-1 text-left">Typical</th>
                  {bid.areas.map((area) => (
                    <th key={area.id} className="px-1 py-1 text-left">{area.name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {bid.typicalAreas.map((typical) => (
                  <tr key={typical.id}>
                    <td className="px-1 py-1">{typical.name}</td>
                    {bid.areas.map((area) => (
                      <td key={area.id} className="px-1 py-1">
                        <CompactInput
                          className="w-16"
                          type="number"
                          value={typical.counts[area.id] ?? 0}
                          onChange={(event) => updateBid(bid.id, (next) => {
                            const target = next.typicalAreas.find((item) => item.id === typical.id);
                            if (target) target.counts[area.id] = Number(event.target.value) || 0;
                          })}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
      {bid.typicals === "groups" ? (
        <ul className="space-y-1 text-xs">
          {bid.typicalGroups.map((group) => (
            <li key={group.id}>{group.name} · {group.markers.length} markers</li>
          ))}
          {bid.typicalGroups.length === 0 ? <li className="text-[#5c6f82]">Draw a frame with the Group tool on the takeoff tab.</li> : null}
        </ul>
      ) : null}
    </div>
  );
}
