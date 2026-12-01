"use client";

import { RESULTS, unitLabel, type ConditionStyle } from "@/ost/types";

const STEPS = [
  ["Projects", "Every job is a bid. Alternates and change orders are child bids under it. Takeoff in each one stays separate."],
  ["Cover sheet", "Job name, client, dates, pages, scale defaults, bid areas, and typical areas or typical groups."],
  ["Conditions", "A condition is one measurable thing: a wall type, a floor, a fixture. You create it once and trace it everywhere it occurs."],
  ["Scale", "Set and verify the scale on every sheet before tracing. Quantities are paper distance divided by that scale."],
  ["Takeoff", "Select a condition and trace it. Check extra conditions of the same style to draw them all with one trace. Linear is a polyline, area is a closed shape, count is a click, and an attachment must sit on a parent."],
  ["Auto count", "Select a count condition, choose Auto count, and box one symbol. Copies of that symbol on the sheet are counted."],
  ["Overlay", "Pick another PDF sheet in the overlay list. Ink that exists only on the current sheet turns red. Ink that exists only on the overlay turns blue. A sheet can have one overlay."],
  ["Auto name", "After a PDF is imported, Auto name reads the title block and fills the sheet number and sheet name."],
  ["Organize", "Layers hide graphics. Bid areas and zones sort quantities. Typical areas repeat a unit. Typical groups repeat a framed detail."],
  ["Estimate", "Quantity 1 times material, labor, and subcontractor prices. Group by type, link an Excel cell, print, or export CSV. Accepted alternates add into the base total. Change orders stay beside it."],
  ["Repeats", "A repeating page multiplies the worksheet. Assign the repeats to bid areas when the same sheet occurs a different number of times in each area. Typical areas and repeating pages are not used together."],
];

export function GuideBook() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 text-sm leading-relaxed text-[#17324d]">
      <div>
        <h2 className="text-base font-semibold">How this takeoff works</h2>
        <p className="mt-1 text-[#5c6f82]">
          This workspace follows the On-Screen Takeoff workflow: bids, conditions, a scaled plan, and a quantity worksheet. Plans markup stays in the Plans tab. This tab is where quantities are built.
        </p>
      </div>
      <section className="space-y-2 rounded-lg border border-[#d5dde6] bg-[#f4f8fc] p-3">
        <h3 className="font-semibold">Show a client, about 15 minutes</h3>
        <p className="text-[#3d5166]">Open File, Load demo bid. The sample is a two-bedroom house traced from a public-domain plan: living and dining, kitchen, two bedrooms, two baths, and a one-car garage.</p>
        <ol className="list-decimal space-y-1 pl-5 text-[#3d5166]">
          <li>Projects. Point at the bid, then the open icon. Mention that the bar says Saved, so nobody has to remember to save.</li>
          <li>Takeoff, sheet A1.1. Hover a room. The card is the condition, the quantity, and the area. The walls are the measured centerlines.</li>
          <li>Conditions list on the left. One row is one thing the builder prices: exterior wall, kitchen floor, a door.</li>
          <li>Sheet A1.2. The roof is a separate page, so floor quantities and roof quantities do not get mixed.</li>
          <li>Bid view, Side terrace. That takeoff is an alternate. It stays out of the base total until someone accepts it.</li>
          <li>Worksheet. Quantity 1 times material, labor, and sub. Excel downloads a workbook. CSV is the same worksheet in a plain file. Print is the page you hand across the table.</li>
          <li>File, Revisions. Save a draft before you change anything in front of them, then Restore if a click goes wrong.</li>
        </ol>
      </section>
      <ol className="space-y-3">
        {STEPS.map(([title, body], index) => (
          <li key={title} className="rounded-lg border border-[#e1e7ee] bg-white p-3">
            <p className="font-semibold">{index + 1}. {title}</p>
            <p className="mt-1 text-[#3d5166]">{body}</p>
          </li>
        ))}
      </ol>
      <section className="space-y-2">
        <h3 className="font-semibold">Condition styles</h3>
        <ul className="list-disc space-y-1 pl-5 text-[#3d5166]">
          <li><strong>Linear</strong> traces walls, pipe, curb, and wire. Height and thickness turn that length into area and volume. Slope stretches the plan length. Drop adds length on every segment. Round up applies to each segment.</li>
          <li><strong>Area</strong> traces slabs, floors, ceilings, and roofs. Backout cuts a hole. A grid counts tiles two ways: average is area divided by tile size, visible counts every whole or partial tile after you align the grid.</li>
          <li><strong>Count</strong> drops one symbol per fixture, column, or door that does not deduct from something else.</li>
          <li><strong>Attachment</strong> sits on a parent. Area shapes attach to area takeoff. Door and window shapes attach to linear takeoff. If “back out from parent” is on, quantity 1 is deducted from the parent’s quantity 1 when the two results share a unit type.</li>
        </ul>
      </section>
      <section className="space-y-2">
        <h3 className="font-semibold">What the tools do</h3>
        <ul className="list-disc space-y-1 pl-5 text-[#3d5166]">
          <li><strong>Select</strong> grabs the symbol or line under the cursor before an area fill. Where areas overlap, the inner one is selected; click the surrounding part for the outer one. White handles move corners. Shift-click adds to the selection, and dragging one selected object moves the rest with it. A click in the legend does not start a trace.</li>
          <li><strong>Backout</strong> cuts a hole in the selected area.</li>
          <li><strong>Align grid</strong> drags the tile grid inside the selected area. Average tile count does not change. Visible tile count and grid length do.</li>
          <li><strong>Split</strong> breaks one linear segment, or cuts an area with two clicks.</li>
          <li><strong>Simplify</strong> drops nearly colinear area corners.</li>
          <li><strong>Calibrate</strong> uses a known dimension on the sheet when the printed scale is missing or wrong.</li>
          <li><strong>Annotations</strong> are dimension, text, highlight, callout, arrow, line, box, oval, cloud, polygon, ink, hotlink, and named view. They do not add quantity.</li>
          <li><strong>Zone</strong> draws a phase boundary. A negative zone subtracts the takeoff whose center falls inside it. The smallest zone wins when they overlap.</li>
          <li><strong>Marker</strong> repeats the takeoff inside a typical-group frame once for each marker.</li>
          <li><strong>Comment</strong> leaves a note with replies on the sheet.</li>
        </ul>
      </section>
      <section className="space-y-2">
        <h3 className="font-semibold">Quantity results</h3>
        <div className="overflow-x-auto rounded-lg border border-[#e1e7ee]">
          <table className="w-full min-w-[36rem] text-left text-xs">
            <thead className="bg-[#f4f7fa] text-[#5c6f82]">
              <tr>
                <th className="px-2 py-2 font-semibold">Result</th>
                <th className="px-2 py-2 font-semibold">Styles</th>
                <th className="px-2 py-2 font-semibold">Calculation</th>
              </tr>
            </thead>
            <tbody>
              {RESULTS.map((result) => (
                <tr key={result.id} className="border-t border-[#eef2f6]">
                  <td className="px-2 py-1.5 font-medium">{result.label}</td>
                  <td className="px-2 py-1.5">{result.styles.join(", ")}</td>
                  <td className="px-2 py-1.5 text-[#3d5166]">{result.formula}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-[#5c6f82]">
          Each condition keeps three results. The estimate prices quantity 1. Page quantities in the conditions list are what you drew on that sheet. The estimate multiplies typical areas, typical-group markers, and repeating pages. Units follow the bid: feet, inches, yards, square feet, cubic yards, or meters.
        </p>
      </section>
      <section className="space-y-2">
        <h3 className="font-semibold">Keyboard</h3>
        <ul className="list-disc space-y-1 pl-5 text-[#3d5166]">
          <li>V select, H pan, T takeoff, K calibrate. Space pans while held.</li>
          <li>Ctrl+A selects every takeoff object on the sheet. Shift-click adds to the selection.</li>
          <li>Ctrl+C copies, Ctrl+V pastes, Ctrl+D duplicates. Rotate 90 turns the selection around its center. Insert vertex adds a point on the first segment.</li>
          <li>Ctrl+G jumps to a page number. Segments snap to the angle in Masters and options. Hold Shift for the shift angle.</li>
          <li>A locked job status blocks new takeoff. Change the status on Projects to unlock it.</li>
        </ul>
      </section>
      <StyleNote style="linear" text="Connect snaps a new end to a nearby end. Trim stops a segment where it meets a roughly perpendicular line." />
      <p className="text-xs text-[#5c6f82]">
        Display unit for areas is {unitLabel("SF")} or {unitLabel("m2")}. Hiding a layer hides graphics only. Locked layers stay in the totals and cannot be edited. File exports a worksheet CSV, a takeoff CSV, an Excel workbook, and the bid file. The plan PDF stays in this browser’s storage.
      </p>
    </div>
  );
}

function StyleNote({ style, text }: { style: ConditionStyle; text: string }) {
  return (
    <p className="rounded-lg bg-[#f4f7fa] px-3 py-2 text-xs text-[#3d5166]">
      <span className="font-semibold uppercase tracking-wide text-[#5c6f82]">{style}. </span>
      {text}
    </p>
  );
}
