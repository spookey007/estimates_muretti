"use client";

import { CompactInput, CompactSelect, FieldSection, Modal, Tabs } from "@/components/ost/bits";
import { useOst } from "@/ost/store";
import {
  AREA_SHAPES,
  LINEAR_SHAPES,
  defaultUnit,
  resultDef,
  resultsFor,
  shapeFamily,
  unitChoices,
  type Bid,
  type Condition,
  type ConditionStyle,
  type ShapeName,
  type UnitSystem,
} from "@/ost/types";
import { measureCaption, measureEntry, parseMeasure } from "@/ost/measure";
import { newId, recolorCondition } from "@/ost/project";
import { useState } from "react";

export function ConditionDialog({
  bid,
  conditionId,
  onClose,
}: {
  bid: Bid;
  conditionId: string | null;
  onClose: () => void;
}) {
  const updateBid = useOst((state) => state.updateBid);
  const types = useOst((state) => state.conditionTypes);
  const saveMaster = useOst((state) => state.saveMaster);
  const existing = bid.conditions.find((item) => item.id === conditionId);
  const [draft, setDraft] = useState<Condition>(() => existing ?? newCondition(bid));
  const [tab, setTab] = useState("identity");
  const results = resultsFor(draft.style);

  const setStyle = (style: ConditionStyle) => {
    const first = resultsFor(style)[0];
    const second = resultsFor(style)[1];
    setDraft((current) => ({
      ...current,
      style,
      color: recolorCondition(style),
      shape: style === "attachment" ? "window1" : current.shape,
      quantity1: first?.id ?? "",
      quantity2: second?.id ?? "",
      quantity3: "",
      unit1: first ? defaultUnit(first.dimension, bid.unitSystem) : "EA",
      unit2: second ? defaultUnit(second.dimension, bid.unitSystem) : "EA",
      unit3: "EA",
    }));
  };

  const setResult = (slot: "quantity1" | "quantity2" | "quantity3", id: string) => {
    const unitSlot = slot === "quantity1" ? "unit1" : slot === "quantity2" ? "unit2" : "unit3";
    const def = resultDef(id);
    setDraft((current) => ({
      ...current,
      [slot]: id,
      [unitSlot]: def ? defaultUnit(def.dimension, bid.unitSystem) : "EA",
    }));
  };

  const save = () => {
    const name = draft.name.trim().slice(0, 255);
    if (!name) return;
    const numberTaken = bid.conditions.some((item) => item.id !== draft.id && item.number === draft.number && draft.number.trim() !== "");
    if (numberTaken) {
      window.alert("That condition number is already used");
      return;
    }
    const nextDraft = { ...draft, name };
    updateBid(bid.id, (next) => {
      const index = next.conditions.findIndex((item) => item.id === nextDraft.id);
      if (index >= 0) next.conditions[index] = nextDraft;
      else next.conditions.push(nextDraft);
    });
    onClose();
  };

  return (
    <Modal
      title={existing ? "Condition properties" : "New condition"}
      subtitle="Style, dimensions, appearance, and up to three quantity results."
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className="btn-secondary text-xs" onClick={() => saveMaster(draft)}>Save to library</button>
          <button type="button" className="btn-primary text-xs" onClick={save}>Save condition</button>
        </>
      }
    >
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "identity", label: "Identity" },
          { id: "measure", label: "Measure" },
          { id: "results", label: "Results" },
          { id: "advanced", label: "Advanced" },
        ]}
      />
      {tab === "identity" ? (
      <div className="space-y-3">
      <FieldSection title="Name" hint="The number must be unique in this bid. The name stops at 255 characters.">
        <label className="space-y-1 text-xs font-semibold text-[#5c6f82] sm:col-span-2">
          Style
          <CompactSelect
            value={draft.style}
            onChange={(event) => setStyle(event.target.value as ConditionStyle)}
          >
            <option value="linear">Linear — walls, pipe, curb, wire</option>
            <option value="area">Area — floors, ceilings, roofs, slabs</option>
            <option value="count">Count — fixtures, columns, footings</option>
            <option value="attachment">Attachment — doors, windows, lights on a parent</option>
          </CompactSelect>
          <span className="block text-[11px] font-medium text-[#1e4d7b]">{STYLE_PURPOSE[draft.style]}</span>
        </label>
        <label className="space-y-1 text-xs font-semibold text-[#5c6f82]">
          Name
          <CompactInput value={draft.name} maxLength={255} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
        </label>
        <label className="space-y-1 text-xs font-semibold text-[#5c6f82]">
          Number
          <CompactInput value={draft.number} onChange={(event) => setDraft({ ...draft, number: event.target.value })} />
        </label>
        <label className="space-y-1 text-xs font-semibold text-[#5c6f82]">
          Folder
          <CompactInput value={draft.folder} onChange={(event) => setDraft({ ...draft, folder: event.target.value })} />
        </label>
        <label className="space-y-1 text-xs font-semibold text-[#5c6f82]">
          Type
          <CompactInput list="ost-condition-types" value={draft.type} onChange={(event) => setDraft({ ...draft, type: event.target.value })} />
          <datalist id="ost-condition-types">
            {types.map((type) => <option key={type.id} value={type.name} />)}
          </datalist>
        </label>
        <label className="space-y-1 text-xs font-semibold text-[#5c6f82]">
          Excel cell
          <CompactInput value={draft.excelCell} placeholder="Sheet1!B12" onChange={(event) => setDraft({ ...draft, excelCell: event.target.value })} />
        </label>
      </FieldSection>
      <FieldSection title="Appearance">
        <label className="space-y-1 text-xs font-semibold text-[#5c6f82]">
          Layer
          <CompactSelect value={draft.layerId} onChange={(event) => setDraft({ ...draft, layerId: event.target.value })}>
            {bid.layers.map((layer) => (
              <option key={layer.id} value={layer.id}>{layer.name}</option>
            ))}
          </CompactSelect>
        </label>
        <label className="space-y-1 text-xs font-semibold text-[#5c6f82]">
          Color
          <input type="color" value={draft.color} onChange={(event) => setDraft({ ...draft, color: event.target.value })} className="h-9 w-full rounded-md border border-[#c5d0db] bg-white" />
        </label>
        <label className="space-y-1 text-xs font-semibold text-[#5c6f82]">
          Pattern
          <CompactSelect value={draft.pattern} onChange={(event) => setDraft({ ...draft, pattern: event.target.value as Condition["pattern"] })}>
            <option value="solid">Solid</option>
            <option value="dashed">Dashed</option>
            <option value="hatch">Hatch</option>
            <option value="cross">Crosshatch</option>
            <option value="dots">Dots</option>
            <option value="transparent">Transparent</option>
          </CompactSelect>
        </label>
      </FieldSection>
      <label className="block space-y-1 text-xs font-semibold text-[#5c6f82]">
        Notes
        <textarea value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} className="field-control min-h-16" />
      </label>
      </div>
      ) : null}
      {tab === "measure" ? (
      <FieldSection
        title="Dimensions"
        hint={bid.unitSystem === "imperial"
          ? "The last two digits are inches. 1200 is 12 ft 0 in. 806 is 8 ft 6 in. 8 is 8 in, not 8 ft. 8' 6\" still works. Slope rise and run stay a ratio, such as 4 and 12."
          : "Type millimeters. 1200 is 1.2 m. 100 is 100 mm. Slope rise and run stay a ratio, such as 4 and 12."}
      >
        <MeasureField label="Height" system={bid.unitSystem} value={draft.height} onChange={(height) => setDraft({ ...draft, height })} />
        <MeasureField label="Thickness" system={bid.unitSystem} value={draft.thickness} onChange={(thickness) => setDraft({ ...draft, thickness })} />
        {draft.style === "linear" ? (
          <>
            <NumberField label="Slope rise (ratio)" value={draft.slopeRise} onChange={(slopeRise) => setDraft({ ...draft, slopeRise })} />
            <NumberField label="Slope run (ratio)" value={draft.slopeRun} onChange={(slopeRun) => setDraft({ ...draft, slopeRun })} />
          </>
        ) : null}
        {draft.style === "area" ? (
          <>
            <label className="flex items-center gap-2 text-xs font-semibold text-[#5c6f82]">
              <input type="checkbox" checked={draft.grid} onChange={(event) => setDraft({ ...draft, grid: event.target.checked })} />
              Grid / tile
            </label>
            <MeasureField label="Gap" system={bid.unitSystem} value={draft.gap} onChange={(gap) => setDraft({ ...draft, gap })} />
            <MeasureField label="Tile width" system={bid.unitSystem} value={draft.tileW} onChange={(tileW) => setDraft({ ...draft, tileW })} />
            <MeasureField label="Tile height" system={bid.unitSystem} value={draft.tileH} onChange={(tileH) => setDraft({ ...draft, tileH })} />
          </>
        ) : null}
        {draft.style === "count" || draft.style === "attachment" ? (
          <>
            <label className="space-y-1 text-xs font-semibold text-[#5c6f82]">
              Shape
              <CompactSelect
                value={draft.shape}
                onChange={(event) => setDraft({ ...draft, shape: event.target.value as ShapeName })}
              >
                <optgroup label="Area shapes">
                  {AREA_SHAPES.map((shape) => (
                    <option key={shape} value={shape}>{shape}</option>
                  ))}
                </optgroup>
                <optgroup label="Openings">
                  {LINEAR_SHAPES.map((shape) => (
                    <option key={shape} value={shape}>{shape}</option>
                  ))}
                </optgroup>
              </CompactSelect>
            </label>
            <p className="self-end text-xs text-[#5c6f82]">
              {draft.style === "attachment"
                ? `${shapeFamily(draft.shape) === "linear" ? "Attaches to a wall" : "Attaches inside an area"}.`
                : shapeFamily(draft.shape) === "linear"
                  ? "Counted opening. It does not deduct from a wall."
                  : "Each click places one symbol."}
            </p>
            <MeasureField label="Shape width" system={bid.unitSystem} value={draft.shapeW} onChange={(shapeW) => setDraft({ ...draft, shapeW })} />
            <MeasureField label="Shape height" system={bid.unitSystem} value={draft.shapeH} onChange={(shapeH) => setDraft({ ...draft, shapeH })} />
          </>
        ) : null}
        {draft.style === "attachment" ? (
          <>
            <label className="space-y-1 text-xs font-semibold text-[#5c6f82]">
              Parent condition
              <CompactSelect value={draft.parentConditionId} onChange={(event) => setDraft({ ...draft, parentConditionId: event.target.value })}>
                <option value="">Any matching style</option>
                {bid.conditions
                  .filter((item) => item.style === shapeFamily(draft.shape))
                  .map((item) => (
                    <option key={item.id} value={item.id}>{item.name}</option>
                  ))}
              </CompactSelect>
            </label>
            <label className="flex items-center gap-2 self-end text-xs font-semibold text-[#5c6f82]">
              <input type="checkbox" checked={draft.backoutFromParent} onChange={(event) => setDraft({ ...draft, backoutFromParent: event.target.checked })} />
              Back out quantity 1 from parent
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold text-[#5c6f82]">
              <input type="checkbox" checked={draft.snapToGrid} onChange={(event) => setDraft({ ...draft, snapToGrid: event.target.checked })} />
              Snap to parent grid
            </label>
          </>
        ) : null}
      </FieldSection>
      ) : null}
      {tab === "results" ? (
      <div className="overflow-x-auto rounded-lg border border-[#e1e7ee]">
        <table className="w-full min-w-[32rem] text-left text-sm">
          <thead className="bg-[#f4f7fa] text-[11px] uppercase tracking-wide text-[#5c6f82]">
            <tr>
              <th className="px-3 py-2 font-semibold">Quantity</th>
              <th className="px-3 py-2 font-semibold">Result</th>
              <th className="px-3 py-2 font-semibold">Unit</th>
            </tr>
          </thead>
          <tbody>
            {(["quantity1", "quantity2", "quantity3"] as const).map((slot, index) => {
              const unitSlot = slot === "quantity1" ? "unit1" : slot === "quantity2" ? "unit2" : "unit3";
              const def = resultDef(draft[slot]);
              return (
                <tr key={slot} className="border-t border-[#eef2f6]">
                  <td className="whitespace-nowrap px-3 py-2 font-semibold text-[#17324d]">Quantity {index + 1}</td>
                  <td className="px-3 py-2">
                    <CompactSelect value={draft[slot]} onChange={(event) => setResult(slot, event.target.value)}>
                      <option value="">None</option>
                      {results.map((result) => (
                        <option key={result.id} value={result.id}>{result.label}</option>
                      ))}
                    </CompactSelect>
                  </td>
                  <td className="px-3 py-2">
                    <CompactSelect
                      value={draft[unitSlot]}
                      onChange={(event) => setDraft({ ...draft, [unitSlot]: event.target.value })}
                    >
                      {unitChoices(def?.dimension ?? "count", bid.unitSystem).map((unit) => (
                        <option key={unit.id} value={unit.id}>{unit.label}</option>
                      ))}
                    </CompactSelect>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      ) : null}
      {tab === "advanced" && draft.style === "linear" ? (
        <FieldSection title="How the line is measured" hint="These settings apply to linear takeoff only. Area, count, and attachment ignore them.">
          <MeasureField label="Round segment up to" system={bid.unitSystem} value={draft.roundTo} onChange={(roundTo) => setDraft({ ...draft, roundTo })} />
          <MeasureField label="Drop / extra length" system={bid.unitSystem} value={draft.dropLength} onChange={(dropLength) => setDraft({ ...draft, dropLength })} />
          <Check label="Manual length entry" checked={draft.manualLength} onChange={(manualLength) => setDraft({ ...draft, manualLength })} />
          <Check label="Curved segments" checked={draft.curved} onChange={(curved) => setDraft({ ...draft, curved })} />
          <Check label="Connect nearby ends" checked={draft.connect} onChange={(connect) => setDraft({ ...draft, connect })} />
          <MeasureField label="Connect tolerance" system={bid.unitSystem} value={draft.connectTolerance} onChange={(connectTolerance) => setDraft({ ...draft, connectTolerance })} />
          <Check label="Trim at perpendicular takeoff" checked={draft.trim} onChange={(trim) => setDraft({ ...draft, trim })} />
        </FieldSection>
      ) : null}
      {tab === "advanced" && draft.style === "area" ? (
        <FieldSection title="How the area is measured" hint="Click the corners, then right-click to close. Backout cuts a hole in the selected area. Align grid moves the tile lines without changing the average tile count. Thickness on the Measure tab is what volume uses.">
          <p className="text-xs font-medium text-[#3d5166] sm:col-span-2">A ceiling, floor, roof, or slab uses this style. The fill appears as soon as the third corner is placed.</p>
        </FieldSection>
      ) : null}
      {tab === "advanced" && (draft.style === "count" || draft.style === "attachment") ? (
        <FieldSection title={draft.style === "count" ? "How the count is placed" : "How the attachment is placed"} hint={draft.style === "count" ? "Each click places one symbol. Shape, width, and height are on the Measure tab. Height is used for total height and volume." : "Click on a wall for a door or window, or inside an area for a fixture. Back out quantity 1 when this opening should come out of the parent."}>
          <p className="text-xs font-medium text-[#3d5166] sm:col-span-2">
            {draft.style === "count"
              ? "Use an opening shape for a door or window that should be counted without deducting from a wall."
              : "An opening shape attaches to a linear wall. An area shape attaches inside a floor, ceiling, or roof."}
          </p>
        </FieldSection>
      ) : null}
    </Modal>
  );
}

const STYLE_PURPOSE: Record<ConditionStyle, string> = {
  linear: "Measures length. Height and thickness also produce area and volume.",
  area: "Measures a closed shape. Thickness produces volume, and a grid counts tiles.",
  count: "Places one object per click. The shape can be a fixture or an opening.",
  attachment: "Places a count on a parent wall or area, and can deduct from that parent.",
};

function newCondition(bid: Bid): Condition {
  const layerId = bid.layers.find((layer) => layer.name === "Architectural")?.id ?? bid.layers[0]?.id ?? "";
  return {
    id: newId(),
    style: "linear",
    type: "General",
    folder: "",
    name: "New condition",
    number: String(bid.conditions.length + 1),
    layerId,
    color: "#0f766e",
    pattern: "solid",
    patternSpacing: 8,
    notes: "",
    height: bid.unitSystem === "metric" ? 2.4 : 8,
    thickness: 0,
    slopeRise: 0,
    slopeRun: 12,
    quantity1: "length",
    quantity2: "",
    quantity3: "",
    unit1: defaultUnit("length", bid.unitSystem),
    unit2: "EA",
    unit3: "EA",
    roundTo: 0,
    dropLength: 0,
    manualLength: false,
    connect: false,
    connectTolerance: bid.unitSystem === "metric" ? 0.15 : 0.5,
    trim: false,
    curved: false,
    grid: false,
    tileW: bid.unitSystem === "metric" ? 0.6 : 2,
    tileH: bid.unitSystem === "metric" ? 1.2 : 4,
    gap: 0,
    shape: "rectangle",
    shapeW: bid.unitSystem === "metric" ? 0.9 : 3,
    shapeH: bid.unitSystem === "metric" ? 2.1 : 7,
    parentConditionId: "",
    backoutFromParent: true,
    snapToGrid: false,
    priceMaterial: 0,
    priceLabor: 0,
    priceSub: 0,
    manualQty1: null,
    excelCell: "",
  };
}

function MeasureField({
  label,
  value,
  system,
  onChange,
}: {
  label: string;
  value: number;
  system: UnitSystem;
  onChange: (value: number) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const live = editing == null ? value : parseMeasure(editing, system);
  return (
    <label className="space-y-1 text-xs font-semibold text-[#5c6f82]">
      <span className="flex items-center gap-1.5">
        {label}
        <span className="rounded bg-[#e7eef6] px-1.5 py-0.5 text-[10px] font-bold text-[#1e4d7b]">{system === "metric" ? "mm" : "ft-in"}</span>
      </span>
      <CompactInput
        value={editing ?? measureEntry(value, system)}
        inputMode="decimal"
        placeholder={system === "metric" ? "1200 = 1.2 m" : "1200 = 12' 00\""}
        onFocus={() => setEditing(measureEntry(value, system))}
        onChange={(event) => setEditing(event.target.value)}
        onBlur={() => {
          if (live != null) onChange(live);
          setEditing(null);
        }}
      />
      <span className="block text-[10px] font-medium text-[#1e4d7b]">{live == null ? "Use 1200, 8' 6\", or 1500 mm" : measureCaption(live, system)}</span>
    </label>
  );
}

function NumberField({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <label className="space-y-1 text-xs font-semibold text-[#5c6f82]">
      {label}
      <CompactInput
        type="number"
        value={Number.isFinite(value) ? value : 0}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-xs font-semibold text-[#5c6f82]">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}
