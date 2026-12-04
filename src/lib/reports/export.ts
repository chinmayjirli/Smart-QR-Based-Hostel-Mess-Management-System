import ExcelJS from "exceljs";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { paiseToRupeesString } from "@/lib/money/paise";
import type { ReportRowMetric, ReportTotals } from "@/lib/reports/insights";

function csvSafeCell(value: string | number): string {
  const str = String(value);
  const escaped = str.replace(/"/g, '""');
  const guarded = /^[=+\-@]/.test(escaped) ? `'${escaped}` : escaped;
  return `"${guarded}"`;
}

export function createReportCsvStream(input: {
  title: string;
  startDate: string;
  endDate: string;
  rows: ReportRowMetric[];
  totals: ReportTotals;
}): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const lines: string[] = [
    csvSafeCell(`${input.title} (${input.startDate} to ${input.endDate} IST)`),
    ["Label", "Booked", "Served", "Cancelled", "No-Show", "Refund Credit (INR)", "Guests"].join(
      ","
    ),
    ...input.rows.map((r) =>
      [
        csvSafeCell(r.label),
        r.booked,
        r.served,
        r.cancelled,
        r.noShow,
        paiseToRupeesString(r.refundCreditPaise),
        r.guests,
      ].join(",")
    ),
    [
      csvSafeCell("TOTAL"),
      input.totals.booked,
      input.totals.served,
      input.totals.cancelled,
      input.totals.noShow,
      paiseToRupeesString(input.totals.refundCreditPaise),
      input.totals.guests,
    ].join(","),
  ];

  let idx = 0;
  const chunkSize = 200;

  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (idx >= lines.length) {
        controller.close();
        return;
      }
      const slice = lines.slice(idx, idx + chunkSize).join("\n") + "\n";
      idx += chunkSize;
      controller.enqueue(encoder.encode(slice));
    },
  });
}

export async function createReportExcelBuffer(input: {
  title: string;
  startDate: string;
  endDate: string;
  rows: ReportRowMetric[];
  totals: ReportTotals;
  insights: string[];
}): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Mess Report");

  sheet.addRow([`${input.title} (${input.startDate} to ${input.endDate} IST)`]);
  sheet.addRow([]);
  sheet.addRow([
    "Label",
    "Booked",
    "Served",
    "Cancelled",
    "No-Show",
    "Refund Credit (INR)",
    "Guests",
  ]);

  for (const r of input.rows) {
    sheet.addRow([
      r.label,
      r.booked,
      r.served,
      r.cancelled,
      r.noShow,
      Number(paiseToRupeesString(r.refundCreditPaise)),
      r.guests,
    ]);
  }

  sheet.addRow([
    "TOTAL",
    input.totals.booked,
    input.totals.served,
    input.totals.cancelled,
    input.totals.noShow,
    Number(paiseToRupeesString(input.totals.refundCreditPaise)),
    input.totals.guests,
  ]);

  if (input.insights.length > 0) {
    sheet.addRow([]);
    sheet.addRow(["Auto Insights"]);
    for (const line of input.insights) {
      sheet.addRow([line]);
    }
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export function createReportPdfBuffer(input: {
  title: string;
  startDate: string;
  endDate: string;
  rows: ReportRowMetric[];
  totals: ReportTotals;
  insights: string[];
}): Buffer {
  const doc = new jsPDF({ orientation: "landscape" });
  doc.setFontSize(14);
  doc.text(input.title, 14, 16);
  doc.setFontSize(10);
  doc.text(`Range (IST): ${input.startDate} to ${input.endDate}`, 14, 22);

  autoTable(doc, {
    startY: 28,
    head: [["Label", "Booked", "Served", "Cancelled", "No-Show", "Refund (INR)", "Guests"]],
    body: [
      ...input.rows.map((r) => [
        r.label,
        String(r.booked),
        String(r.served),
        String(r.cancelled),
        String(r.noShow),
        paiseToRupeesString(r.refundCreditPaise),
        String(r.guests),
      ]),
      [
        "TOTAL",
        String(input.totals.booked),
        String(input.totals.served),
        String(input.totals.cancelled),
        String(input.totals.noShow),
        paiseToRupeesString(input.totals.refundCreditPaise),
        String(input.totals.guests),
      ],
    ],
  });

  const lastY =
    (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 40;
  let y = lastY + 10;
  doc.setFontSize(10);
  for (const line of input.insights) {
    if (y > 190) {
      doc.addPage();
      y = 18;
    }
    doc.text(`- ${line}`, 14, y);
    y += 6;
  }

  return Buffer.from(doc.output("arraybuffer"));
}
