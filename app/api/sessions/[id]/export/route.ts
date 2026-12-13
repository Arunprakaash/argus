import { NextResponse } from "next/server";
import { callerForSession, isDenied } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";
import { getSessionDetail } from "@/lib/data";
import { fmtDate } from "@/lib/format";
import { getRequestTimeZone } from "@/lib/tz-server";
import { buildSessionExport, transcriptText, type SessionExport } from "@/lib/session-export";
import { EXPORT_FORMATS, isExportFormat, type ExportFormat } from "@/lib/export-formats";
import { sessionPdf } from "@/lib/session-pdf";
import { sessionWorkbook } from "@/lib/session-xlsx";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One session as a file: ?format=xlsx (default), pdf or txt.
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const format = new URL(req.url).searchParams.get("format") ?? "xlsx";
  if (!isExportFormat(format)) return NextResponse.json({ error: `format must be one of ${Object.keys(EXPORT_FORMATS).join(", ")}` }, { status: 400 });
  const caller = await callerForSession(req, id, PERMISSIONS.transcriptsRead);
  if (isDenied(caller)) return caller;
  const data = await getSessionDetail(caller.workspaceId, id, { media: false });
  if (!data) return NextResponse.json({ error: "not found" }, { status: 404 });

  const tz = await getRequestTimeZone();
  const x = buildSessionExport(data, tz);
  const body = await render(format, x, tz);
  return new NextResponse(body, {
    headers: {
      "Content-Type": EXPORT_FORMATS[format].mime,
      "Content-Disposition": `attachment; filename="${x.filename}.${format}"`,
    },
  });
}

async function render(format: ExportFormat, x: SessionExport, tz: string): Promise<BodyInit> {
  switch (format) {
    case "pdf":
      return new Uint8Array(await sessionPdf(x, fmtDate(new Date().toISOString(), tz)));
    case "txt":
      return transcriptText(x);
    case "xlsx":
      return sessionWorkbook(x);
  }
}
