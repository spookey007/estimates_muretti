# On-Screen Takeoff — feature list

This file is the map of On Center / ConstructConnect On-Screen Takeoff, matched against this Takeoff tab. “Built” means the behavior is in this tool. “Partial” means the behavior exists, with a limit called out on that line. “On Center service” means it needs their Windows program, cloud, license, or hardware.

Source: the On-Screen Takeoff window (Bids, Image, Takeoff, Worksheet, condition grid, status bar) and the ConstructConnect On-Screen Takeoff user guide.

## Window

| Feature | What it does | Here |
| --- | --- | --- |
| Bids | List of jobs. Open, search, duplicate, delete. | Built |
| Image | The plan sheet, page list, annotations, overlay. Takeoff quantities stay on the sheet. | Built |
| Takeoff | Conditions grid plus tracing on the sheet. This is the main measuring screen. | Built |
| Worksheet | Quantity 1 times material, labor, and sub prices. Print and CSV. | Built |
| Project Express | Uploads a bid so another person can open it. The second opener is read-only. | Partial. This tool stores the bid in Postgres for the signed-in account. Send downloads the bid file. There is no On Center cloud share. |
| Cover Sheet | Job name, client, dates, status, estimator, pages, scales, folders, repeats, areas, typicals. | Built |
| Send | Hands the bid to someone else. | Partial. Downloads the bid JSON. File → Import bid JSON opens it. |
| Bid View | Base bid, alternates, change orders, page list, notes. | Built |
| Conditions grid | No., color, name, Qty 1, Qty 2, grouped by folder. Click selects. Double-click edits. A check draws that condition together with the selected one. | Built |
| Zones list | Named regions. A negative zone subtracts. | Built |
| Status bar | Date, page n of n, image size in inches, live length while tracing, zoom percent, coordinates, estimator. | Built |
| Page size | Letter, Tabloid, Arch C, Arch D, Arch E. On a blank sheet with no takeoff, the paper size changes the sheet. A PDF keeps its image size. | Built |
| Sheet name | Page dropdown shows index, name, and sheet number. Prev and Next move through the set. | Built |
| Scale readout | The sheet scale, such as 1/8" = 1'-0", sits on the sheet bar. Verify marks it checked. | Built |
| Zoom percent | Shown on the sheet bar and the status bar. | Built |
| Hover label | Pointing at takeoff shows the condition name, Qty 1, Qty 2, and the bid area. | Built |
| Menus | File, Edit, View, Bid, Help. | Built. Image and Master commands live on those menus and the tabs. |

## Measuring

| Feature | What it does | Here |
| --- | --- | --- |
| Linear | Polyline. Needs two points and a measurable length. | Built |
| Area | Closed shape. Needs three points and a measurable area. | Built |
| Count | One click, one object. | Built |
| Attachment | Must sit on a linear or area parent. It cannot be dragged onto a different parent. | Built |
| Multi-condition | Check extra conditions of the same style. One trace draws all of them. | Built |
| Continuous mode | The next segment starts where the last one ended. | Built |
| Backout | A hole that must sit inside the selected area. Quantity is gross minus those holes. | Built |
| Slope | Length is the slope hypotenuse. Each segment can round up. | Built |
| Both sides | Linear quantity can be height times length times two. | Built |
| Volume | Height times thickness times length, or area times thickness. | Built |
| Grid / tile | Area divided by tile size, visible tiles after alignment, grid length without the perimeter. | Built |
| Align grid | Drag the pattern of a selected area. | Built |
| Simplify | Drops nearly straight corners. | Built |
| Negative takeoff | The object checkbox or a negative zone flips the sign once. They do not stack. Ten counts with one negative is eight. | Built |
| Auto count | Box one symbol. Matching symbols on that sheet are counted. | Partial. This matches the drawn box on the rendered sheet. It is not Takeoff BOOST pixel AI. |
| Snap | Freehand, 15 degrees, or 90 degrees. Shift uses the second snap angle. A right-angle mark shows near 90 degrees. | Built |
| Calibrate | Two clicks and a known distance set the scale. | Built |
| Unverified scale | Takeoff is allowed. The status bar says the scale is not verified. A scale of zero blocks new takeoff. | Built |
| Sheet clamp | Points and drags stay on the sheet. | Built |
| Split | Click a line, or cut an area with two points. | Built |

## Conditions, styles, masters

| Feature | What it does | Here |
| --- | --- | --- |
| Condition | Name up to 255 characters. Condition number must be unique in the bid. Type comes from the master list and can also be typed. | Built |
| Two quantities | Each condition has Qty 1 and Qty 2, with their own result and unit. Both show in the grid and on the hover label. | Built |
| Style library | Save conditions as masters and drop them into a bid. Style sets group them. | Built |
| Employees | Estimator list. An employee used on a bid is kept if the list is edited. | Built |
| Job status | First status is the default for a new bid. Awarded and Closed lock the bid. A locked bid can change status and nothing else. Status names are limited to 50 characters. A status in use cannot be removed. | Built |
| Condition types | Master list used by the condition form. | Built |
| Default layers | New bids pick up master layer colors. | Built |
| Options | Snap angles, right-angle mark, annotation color, unit system for File → New bid. | Built |

## Pages and plans

| Feature | What it does | Here |
| --- | --- | --- |
| PDF import | Each PDF page becomes a sheet. | Built |
| Blank sheet | A sheet with no PDF. | Built |
| Folders | A discipline name on the sheet. | Partial. One text folder, not a collapsible tree. |
| Repeating pages | The number multiplies worksheet totals. Typical areas turn this multiplier off. Copies can be assigned to bid areas. | Partial. The sheet is one record with a repeat count. The product creates that many virtual pages, and only the sheet number and name of a virtual page can be edited. |
| Overlay | One other sheet on this sheet. Red is only on the base. Blue is only on the overlay. The overlay is stretched to the base. | Built |
| Auto name | Reads the title block and fills sheet number and sheet name. | Partial. Uses the PDF text layer in the title-block corner. Takeoff BOOST uploads the PDF to On Center and finds the title block with AI. |
| Hotlink | Double-click jumps to another sheet. | Built |
| Named view | A saved rectangle on a sheet. | Built |
| Annotations | Dimension, text, highlight, callout, arrow, line, box, oval, cloud, polygon, ink. Dimensions are not quantities. | Built |
| Comments | A note with replies. | Built |
| Layers | Show, hide, lock, color. A locked layer blocks new takeoff on it. | Built |

## Areas, zones, typicals

| Feature | What it does | Here |
| --- | --- | --- |
| Bid areas | Up to three levels. One object has one area. New takeoff uses the area selected on the toolbar. | Built |
| Zones | Cannot overlap or be drawn inside each other. A negative zone subtracts. | Partial. A new zone that overlaps is refused. An object is in the zone that contains its center. The product can cut one object with a zone, and a count joins a zone when more than half of its box is inside. |
| Typical areas | One height per typical. The multiplier shows on the worksheet, not as extra graphics on the page. | Built. A common wall assigned to two typicals is not detected. |
| Typical groups | A frame plus markers. A marker can count as more than one. | Built |
| Typical areas vs repeating pages | A bid uses one or the other. The cover sheet blocks the switch when the other list already has rows. | Built |
| Typical groups and repeating pages | Both can multiply the same bid. | Built |

## Estimate and output

| Feature | What it does | Here |
| --- | --- | --- |
| Worksheet prices | Material, labor, subcontractor, markup. Accepted alternates add into the contract. Change orders stay separate. | Built |
| Hide zeros, group by type, area filter, manual quantity | Worksheet controls. | Built |
| Excel cell | A cell name stored on the condition, plus a sheet name on the bid. CSV export. | Partial. There is no live Excel workbook link. |
| Summary | By condition, page, or zone. Group by type or layer. Sort by name or quantity. CSV. | Built |
| Print worksheet | The browser print dialog. | Built |
| Print the plan with takeoff | The product prints the sheet, with layer and area filters. | Not built |
| Undo | 25 steps for bids, masters, and style sets. Master-list edits and a locked-bid rejection are not undone. | Built |

## Copy, selection, keyboard

| Feature | What it does | Here |
| --- | --- | --- |
| Select | Click picks one object. Shift-click toggles. An empty click clears. Drag moves the selection. | Built |
| Pick order | Vertex, comment, marker, count, line, zone edge, smallest area, then annotation fill. | Built. This order is for this tool. |
| Copy, paste, duplicate | Same scale required. Every point must fit the destination sheet. An attachment whose parent is not in the copy is skipped. Paste stays inside the open bid. | Partial. The product can paste into another bid and create the missing conditions. |
| Select all, rotate 90, insert vertex | Insert vertex adds the midpoint of the first segment. | Partial |
| Arrow nudge | Moves the selection by a small step. An attachment that would leave its parent stays put. | Built |
| Delete | Blocked when the job status is locked. | Built |
| Keys | V select, H pan, T takeoff, K calibrate, Space pan, Shift snap, Enter finish, Escape cancel, Backspace drop last point, Ctrl/Cmd A, C, V, D, G. | Built |

## Storage

| Feature | What it does | Here |
| --- | --- | --- |
| Bid file | The product uses an `.ost` database (Access or SQL Server). | Partial. This tool saves JSON and a Postgres document per user (`ost_documents`). PDF bytes stay in the browser. |
| Second user lock | Opening a shared bid makes it read-only for the next person. Compact/repair clears a stuck lock. | On Center service |
| Masters database | Employees, statuses, types, layers, and styles shared by new bids. | Built, stored with the takeoff document |

## Not in this tool

These are On Center products, services, or hardware. The tabs and this file name them so the window matches the product. They do not call On Center.

- Licensing, activation codes, and the Windows installer
- Takeoff BOOST auto-scale, auto-link, and cloud auto-name
- Project Express servers
- Digitizer tablet and its swapped snap angles
- Sound cues
- Digital Production Control and Quick Bid
- A live Excel COM link
