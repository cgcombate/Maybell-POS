/** CSV helpers for client-side report exports. */

const FORMULA_PREFIX_RE = /^[=+\-@]/;

function escapeCsvValue(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";

  // Numbers (including negative money/stock values) are written verbatim.
  if (typeof value === "number") return String(value);

  // Neutralize spreadsheet formula injection on free-text fields.
  const text = FORMULA_PREFIX_RE.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildCsv(rows: Array<Array<string | number | null | undefined>>): string {
  return rows
    .map((row) => row.map(escapeCsvValue).join(","))
    .join("\r\n");
}

/** Triggers a UTF-8 CSV download (with BOM so Excel keeps the ₱ symbol). */
export function downloadCsv(filename: string, rows: Array<Array<string | number | null | undefined>>): void {
  const csv = buildCsv(rows);
  const blob = new Blob([`\uFEFF${csv}\r\n`], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
