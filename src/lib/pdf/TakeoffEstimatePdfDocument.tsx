import { Document, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";

export type TakeoffEstimatePdfLine = {
  code: string;
  name: string;
  detail: string;
  widthIn: number;
  heightIn?: number;
  depthIn?: number;
  qty: number;
  euroEach: number;
  evidence: string;
};

export type TakeoffEstimatePdfData = {
  logo: string;
  bidName: string;
  pageLabel: string;
  name: string;
  when: string;
  customPrompt?: string;
  groupLabel: string;
  copies: number;
  volumeM3: number;
  euro: number;
  markedUpUsd: number;
  transportUsd: number;
  proposalUsd: number;
  installedUsd: number;
  shopDrawingsUsd: number;
  fieldMeasurementsUsd: number;
  samplesUsd: number;
  materialsUsd: number;
  fabricationUsd: number;
  distributionUsd: number;
  installationUsd: number;
  punchListUsd: number;
  lines: TakeoffEstimatePdfLine[];
  unmatched: { code: string; widthIn: number; qty: number; reason: string }[];
  skipped: { label: string; reason: string }[];
};

const ink = "#17324d";
const body = "#334155";
const muted = "#5c6f82";
const line = "#d5dde6";
const paper = "#f4f7fa";

const styles = StyleSheet.create({
  page: {
    fontFamily: "Helvetica",
    fontSize: 9,
    color: body,
    paddingTop: 28,
    paddingBottom: 46,
    paddingHorizontal: 32,
    backgroundColor: "#ffffff",
  },
  bar: { position: "absolute", top: 0, left: 0, right: 0, height: 5, backgroundColor: ink },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 },
  logo: { width: 132, height: 28, objectFit: "contain" },
  docKicker: { fontSize: 8, color: muted, textAlign: "right", letterSpacing: 1.1, textTransform: "uppercase" },
  docTitle: { marginTop: 2, fontSize: 13, fontFamily: "Helvetica-Bold", color: ink, textAlign: "right" },
  docSub: { marginTop: 2, fontSize: 8, color: muted, textAlign: "right" },
  rule: { borderBottomWidth: 1, borderBottomColor: ink, marginBottom: 12 },
  boxes: { flexDirection: "row", gap: 8, marginBottom: 10 },
  box: { flex: 1, borderWidth: 1, borderColor: line, borderRadius: 3, padding: 8, backgroundColor: "#ffffff" },
  boxLabel: { fontSize: 7, color: muted, textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 3 },
  boxValue: { fontSize: 9, color: ink, fontFamily: "Helvetica-Bold", lineHeight: 1.35 },
  boxHint: { marginTop: 2, fontSize: 7.5, color: body, lineHeight: 1.35 },
  totals: { flexDirection: "row", gap: 8, marginBottom: 12 },
  proposal: { flex: 1, backgroundColor: ink, borderRadius: 3, padding: 10 },
  proposalLabel: { fontSize: 7.5, color: "#d5dde6", textTransform: "uppercase", letterSpacing: 0.7 },
  proposalValue: { marginTop: 3, fontSize: 16, color: "#ffffff", fontFamily: "Helvetica-Bold" },
  proposalHint: { marginTop: 3, fontSize: 7.5, color: "#d5dde6", lineHeight: 1.35 },
  installed: { flex: 1, borderWidth: 1.5, borderColor: ink, borderRadius: 3, padding: 10 },
  note: { borderWidth: 1, borderColor: line, backgroundColor: paper, borderRadius: 3, padding: 8, marginBottom: 12 },
  noteText: { fontSize: 8, color: body, lineHeight: 1.4 },
  section: { marginTop: 4, marginBottom: 8, fontSize: 9, fontFamily: "Helvetica-Bold", color: ink, textTransform: "uppercase", letterSpacing: 0.5 },
  table: { borderWidth: 1, borderColor: line, borderRadius: 3, overflow: "hidden" },
  head: { flexDirection: "row", backgroundColor: ink, paddingVertical: 5, paddingHorizontal: 6 },
  th: { fontSize: 7, color: "#f8fafc", fontFamily: "Helvetica-Bold", textTransform: "uppercase", letterSpacing: 0.3 },
  row: { flexDirection: "row", paddingVertical: 5, paddingHorizontal: 6, borderTopWidth: 1, borderTopColor: line },
  stripe: { backgroundColor: paper },
  td: { fontSize: 8, color: body, lineHeight: 1.3 },
  tdInk: { fontSize: 8, color: ink, fontFamily: "Helvetica-Bold" },
  empty: { padding: 10, fontSize: 8, color: muted },
  warn: { borderWidth: 1, borderColor: "#fdba74", backgroundColor: "#fff7ed", borderRadius: 3, padding: 8, marginBottom: 10 },
  warnTitle: { fontSize: 8, fontFamily: "Helvetica-Bold", color: "#9a3412", marginBottom: 3 },
  warnLine: { fontSize: 8, color: "#9a3412", lineHeight: 1.35, marginTop: 1 },
  breakdown: { borderWidth: 1, borderColor: line, borderRadius: 3, overflow: "hidden" },
  breakRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 4, paddingHorizontal: 8, borderTopWidth: 1, borderTopColor: line },
  breakLabel: { fontSize: 8, color: body },
  breakValue: { fontSize: 8, color: ink, fontFamily: "Helvetica-Bold" },
  fine: { marginTop: 8, fontSize: 7.5, color: muted, lineHeight: 1.4 },
  footer: {
    position: "absolute",
    bottom: 16,
    left: 32,
    right: 32,
    borderTopWidth: 1,
    borderTopColor: line,
    paddingTop: 6,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  footerText: { fontSize: 7, color: muted },
});

function money(amount: number, currency: "USD" | "EUR"): string {
  const formatted = amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return currency === "EUR" ? `EUR ${formatted}` : `$${formatted}`;
}

function sizeOf(line: TakeoffEstimatePdfLine): string {
  const parts = [String(line.widthIn)];
  if (line.heightIn) parts.push(String(line.heightIn));
  if (line.depthIn) parts.push(String(line.depthIn));
  return parts.join(" × ");
}

export function TakeoffEstimatePdfDocument({ data }: { data: TakeoffEstimatePdfData }) {
  const kitchens = `${data.copies} ${data.copies === 1 ? "kitchen" : "kitchens"}`;
  const title = data.name || data.pageLabel || "Kitchen estimate";
  const rows = [
    ["Catalog euro, after 6%", money(data.euro, "EUR")],
    ["Marked-up cabinet price", money(data.markedUpUsd, "USD")],
    ["Shipping share", money(data.transportUsd, "USD")],
    ["Shop drawings", money(data.shopDrawingsUsd, "USD")],
    ["Field measurements", money(data.fieldMeasurementsUsd, "USD")],
    ["Samples", money(data.samplesUsd, "USD")],
    ["Materials in hand", money(data.materialsUsd, "USD")],
    ["Fabrication", money(data.fabricationUsd, "USD")],
    ["Distribution", money(data.distributionUsd, "USD")],
    ["Installation", money(data.installationUsd, "USD")],
    ["Punch list", money(data.punchListUsd, "USD")],
  ];
  const flexes = [0.7, 0.95, 1.7, 2.3, 1.45, 1.25];
  const cell = (index: number, align: "left" | "right" = "left") => ({ flexGrow: flexes[index], flexBasis: 0, textAlign: align, paddingRight: 4 });
  return (
    <Document title={`${data.bidName} kitchen estimate`} author="Muretti">
      <Page size="LETTER" style={styles.page}>
        <View style={styles.bar} fixed />
        <View style={styles.header}>
          {/* eslint-disable-next-line jsx-a11y/alt-text */}
          <Image src={data.logo} style={styles.logo} />
          <View>
            <Text style={styles.docKicker}>Kitchen estimate</Text>
            <Text style={styles.docTitle}>{title}</Text>
            <Text style={styles.docSub}>{data.when || "Prepared today"}</Text>
          </View>
        </View>
        <View style={styles.rule} />
        <View style={styles.boxes}>
          <View style={styles.box}>
            <Text style={styles.boxLabel}>Bid</Text>
            <Text style={styles.boxValue}>{data.bidName || "Estimate"}</Text>
            <Text style={styles.boxHint}>{data.pageLabel || "Open page"}</Text>
          </View>
          <View style={styles.box}>
            <Text style={styles.boxLabel}>Price group</Text>
            <Text style={styles.boxValue}>{data.groupLabel}</Text>
          </View>
          <View style={styles.box}>
            <Text style={styles.boxLabel}>Quantity</Text>
            <Text style={styles.boxValue}>{kitchens}</Text>
            <Text style={styles.boxHint}>{data.volumeM3.toFixed(3)} m³ each</Text>
          </View>
        </View>
        <View style={styles.totals}>
          <View style={styles.proposal}>
            <Text style={styles.proposalLabel}>Proposal</Text>
            <Text style={styles.proposalValue}>{money(data.proposalUsd, "USD")}</Text>
            <Text style={styles.proposalHint}>Cabinets plus shipping for {kitchens}</Text>
          </View>
          <View style={styles.installed}>
            <Text style={styles.boxLabel}>With installation</Text>
            <Text style={[styles.proposalValue, { color: ink }]}>{money(data.installedUsd, "USD")}</Text>
            <Text style={styles.boxHint}>Adds distribution, installation, and punch list</Text>
          </View>
        </View>
        {data.customPrompt ? (
          <View style={styles.note}>
            <Text style={styles.noteText}>Instructions: {data.customPrompt}</Text>
          </View>
        ) : null}
        <Text style={styles.section}>Cabinets on this page</Text>
        <View style={styles.table}>
          <View style={styles.head}>
            {["Qty", "Code", "W × H × D", "Cabinet", "Read", "Catalog"].map((label, index) => (
              <Text key={label} style={[styles.th, cell(index, index === 5 ? "right" : "left")]}>{label}</Text>
            ))}
          </View>
          {data.lines.length === 0 ? <Text style={styles.empty}>No cabinet on this page matched the catalog.</Text> : data.lines.map((item, index) => (
            <View key={`${item.code}-${index}`} style={[styles.row, index % 2 === 1 ? styles.stripe : {}]} wrap={false}>
              <Text style={[styles.tdInk, cell(0)]}>{item.qty}</Text>
              <Text style={[styles.tdInk, cell(1)]}>{item.code}</Text>
              <Text style={[styles.td, cell(2)]}>{sizeOf(item)}</Text>
              <Text style={[styles.td, cell(3)]}>{item.name}{item.detail ? ` · ${item.detail}` : ""}</Text>
              <Text style={[styles.td, cell(4)]}>{item.evidence || "—"}</Text>
              <Text style={[styles.td, cell(5, "right")]}>{money(item.euroEach, "EUR")}</Text>
            </View>
          ))}
        </View>
        {data.unmatched.length || data.skipped.length ? (
          <View style={[styles.warn, { marginTop: 10 }]}>
            <Text style={styles.warnTitle}>Not priced</Text>
            {data.unmatched.map((item, index) => (
              <Text key={`u-${index}`} style={styles.warnLine}>{item.qty} × {item.code}, {item.widthIn} in wide. {item.reason}</Text>
            ))}
            {data.skipped.map((item, index) => (
              <Text key={`s-${index}`} style={styles.warnLine}>{item.label}. {item.reason}</Text>
            ))}
          </View>
        ) : null}
        <Text style={styles.section}>One kitchen</Text>
        <View style={styles.breakdown}>
          {rows.map(([label, value], index) => (
            <View key={label} style={[styles.breakRow, index === 0 ? { borderTopWidth: 0 } : {}]}>
              <Text style={styles.breakLabel}>{label}</Text>
              <Text style={styles.breakValue}>{value}</Text>
            </View>
          ))}
        </View>
        <Text style={styles.fine}>
          {data.copies > 1 ? `The lines above are for one kitchen. The proposal and the installed total are for ${kitchens}. ` : ""}
          Catalog amounts are euro per cabinet. The 6% adjustment, the 20% markup, and the 1.11 exchange rate follow the price workbook. Shipping is this kitchen’s share of the shipment. This sheet prices the measured page only.
        </Text>
        <View style={styles.footer} fixed>
          <Text style={styles.footerText}>Muretti · Kitchen estimate · {data.bidName || "Bid"}</Text>
          <Text style={styles.footerText} render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}
