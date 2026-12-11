// The session's PDF report: header, summary, the report sections and the
// transcript, laid out from the same SessionExport as the Excel download.

import path from "node:path";
import type { ReactNode } from "react";
import { Document, Font, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { Line, SessionExport, Section } from "./session-export";

// The app's typeface (SIL OFL, lib/fonts/OFL.txt). Traced into the export route by next.config.
const FONTS = path.join(process.cwd(), "lib/fonts");
Font.register({
  family: "Manrope",
  fonts: [
    { src: path.join(FONTS, "Manrope-Regular.ttf"), fontWeight: 400 },
    { src: path.join(FONTS, "Manrope-SemiBold.ttf"), fontWeight: 600 },
    { src: path.join(FONTS, "Manrope-Bold.ttf"), fontWeight: 700 },
  ],
});
// Wrap at spaces only; no hyphenating names or ids.
Font.registerHyphenationCallback((word) => [word]);

// Light-theme values of the tokens in app/globals.css.
const C = {
  text: "#1a3940", // --text (teal-800)
  muted: "#536b70", // --muted (ink-600)
  faint: "#8fa3a3", // --muted-2 (ink-400)
  border: "#dee8e5", // --border (ink-150)
  panel: "#f1f7f5", // --panel (ink-50)
  primary: "#24555f", // --primary (teal-700)
};

const st = StyleSheet.create({
  page: { fontFamily: "Manrope", fontSize: 9.5, color: C.text, paddingTop: 40, paddingBottom: 56, paddingHorizontal: 40 },
  // Line height goes on body text, never the page: a page-level lineHeight hides the page-number footer (react-pdf).
  body: { fontSize: 9.5, lineHeight: 1.45 },
  eyebrow: { fontSize: 8, fontWeight: 600, color: C.faint, letterSpacing: 0.8, textTransform: "uppercase", marginBottom: 6 },
  title: { fontSize: 20, fontWeight: 700, color: C.text, lineHeight: 1.2 },
  subtitle: { fontSize: 10, color: C.muted, marginTop: 3 },
  summary: { flexDirection: "row", flexWrap: "wrap", marginTop: 18, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 10 },
  fact: { width: "33.33%", paddingRight: 10, marginBottom: 9 },
  factLabel: { fontSize: 7.5, color: C.muted, marginBottom: 1 },
  factValue: { fontSize: 9.5, fontWeight: 600 },
  h2: { fontSize: 12, fontWeight: 700, color: C.text, marginTop: 20, marginBottom: 6 },
  table: { borderTopWidth: 1, borderTopColor: C.border },
  tr: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: C.border },
  th: { backgroundColor: C.panel },
  cell: { paddingVertical: 4, paddingHorizontal: 5 },
  thText: { fontSize: 7.5, fontWeight: 600, color: C.muted },
  line: { flexDirection: "row", paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: C.border },
  lineAt: { width: 34, fontSize: 8, color: C.faint, paddingTop: 1 },
  lineBody: { flex: 1 },
  speaker: { fontSize: 8.5, fontWeight: 700, color: C.primary, marginBottom: 1 },
  footer: { position: "absolute", bottom: 22, left: 40, right: 40, fontSize: 7.5, color: C.faint },
});

/** A heading kept with what follows it: never left alone at the bottom of a page. */
function Heading({ title, children }: { title: string; children: ReactNode }) {
  return <View wrap={false}><Text style={st.h2}>{title}</Text>{children}</View>;
}

function Table({ section }: { section: Section }) {
  const cols = section.columns.map((c, i) => ({ ...c, i })).filter((c) => c.inReport !== false);
  const row = (cells: (string | number)[], key: number, head = false) => (
    <View key={key} style={head ? [st.tr, st.th] : st.tr} wrap={false}>
      {cols.map((c) => (
        <View key={c.i} style={[st.cell, { flex: c.width }]}>
          <Text style={head ? st.thText : st.body}>{String(cells[c.i] ?? "")}</Text>
        </View>
      ))}
    </View>
  );
  const [first, ...rest] = section.rows;
  return (
    <View>
      <Heading title={section.title}>
        <View style={st.table}>
          {row(section.columns.map((c) => c.label), -1, true)}
          {first && row(first, 0)}
        </View>
      </Heading>
      {rest.map((r, i) => row(r, i + 1))}
    </View>
  );
}

function Turn({ line }: { line: Line }) {
  return (
    <View style={st.line} wrap={false}>
      <Text style={st.lineAt}>{line.at}</Text>
      <View style={st.lineBody}>
        <Text style={st.speaker}>{line.speaker}</Text>
        <Text style={st.body}>{line.text}</Text>
      </View>
    </View>
  );
}

/** Filled summary fields; long values (room, session id) last, on a row of their own. */
function facts(x: SessionExport): [string, string, boolean][] {
  const all = x.summary.filter(([, v]) => v !== "" && v != null).map(([k, v]): [string, string, boolean] => [k, String(v), String(v).length > 28]);
  return [...all.filter((f) => !f[2]), ...all.filter((f) => f[2])];
}

function Report({ x, generated }: { x: SessionExport; generated: string }) {
  return (
    <Document title={`${x.title} · ${x.subtitle}`} author="Argus" creator="Argus">
      <Page size="A4" style={st.page}>
        <Text style={st.eyebrow}>Session report</Text>
        <Text style={st.title}>{x.title}</Text>
        <Text style={st.subtitle}>{x.subtitle}</Text>

        <View style={st.summary}>
          {facts(x).map(([k, v, wide]) => (
            <View key={k} style={[st.fact, wide ? { width: "100%" } : {}]}>
              <Text style={st.factLabel}>{k}</Text>
              <Text style={st.factValue}>{v}</Text>
            </View>
          ))}
        </View>

        {x.sections.filter((s) => s.report && s.rows.length).map((s) => <Table key={s.title} section={s} />)}

        <Heading title="Transcript">
          {x.transcript.length ? <Turn line={x.transcript[0]} /> : <Text style={{ color: C.muted }}>No transcript.</Text>}
        </Heading>
        {x.transcript.slice(1).map((l, i) => <Turn key={i} line={l} />)}
        <Text style={st.footer} fixed render={({ pageNumber, totalPages }) => `${x.title} · Argus · ${generated} · Page ${pageNumber} of ${totalPages}`} />
      </Page>
    </Document>
  );
}

export function sessionPdf(x: SessionExport, generated: string): Promise<Buffer> {
  return renderToBuffer(<Report x={x} generated={generated} />);
}
