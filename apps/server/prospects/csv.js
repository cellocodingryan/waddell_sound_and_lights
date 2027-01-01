export const contactFields = [
  "company_name",
  "contact_name",
  "email",
  "phone",
  "website",
  "industry",
  "location",
  "acquisition_source",
  "tags",
  "notes",
  "status",
];
export function parseCsv(input) {
  if (typeof input !== "string" || Buffer.byteLength(input) > 2 * 1024 * 1024)
    throw Error("CSV must be text smaller than 2 MB.");
  const rows = [];
  let row = [],
    cell = "",
    quoted = false,
    closed = false;
  input = input.replace(/^\uFEFF/, "");
  for (let i = 0; i <= input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char === undefined) throw Error("Unclosed quoted CSV field.");
      if (char === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else cell += char;
      continue;
    }
    if (char === '"') {
      if (cell || closed) throw Error("Unexpected quote in CSV field.");
      quoted = true;
      continue;
    }
    if (char === "," || char === "\n" || char === "\r" || char === undefined) {
      row.push(cell);
      cell = "";
      closed = false;
      if (char !== ",") {
        if (row.some((value) => value !== "")) rows.push(row);
        row = [];
        if (char === "\r" && input[i + 1] === "\n") i++;
      }
      continue;
    }
    if (closed) throw Error("Unexpected characters after a quoted field.");
    cell += char;
  }
  if (!rows.length) throw Error("CSV is empty.");
  const headers = rows.shift().map((value) => value.trim());
  if (
    headers.some((value) => !value) ||
    new Set(headers).size !== headers.length
  )
    throw Error("CSV headers must be nonempty and unique.");
  if (rows.length > 5000) throw Error("Import at most 5,000 rows at a time.");
  if (rows.some((row) => row.length !== headers.length))
    throw Error(
      "Each CSV row must have the same number of columns as its header.",
    );
  return { headers, rows };
}
export function mappedRows(csv, mapping = {}) {
  const { headers, rows } = parseCsv(csv);
  for (const [field, column] of Object.entries(mapping)) {
    if (!contactFields.includes(field) || !headers.includes(column))
      throw Error("Invalid column mapping.");
  }
  return {
    headers,
    rows: rows.map((row) =>
      Object.fromEntries(
        contactFields.map((field) => {
          const index = headers.indexOf(mapping[field] || field);
          return [field, index < 0 ? "" : row[index]];
        }),
      ),
    ),
  };
}
const csvCell = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
export function exportCsv(rows) {
  return [
    contactFields.map(csvCell).join(","),
    ...rows.map((row) =>
      contactFields
        .map((field) => {
          let value = Array.isArray(row[field])
            ? row[field].join(";")
            : row[field];
          if (typeof value === "string" && /^[\s]*[=+@-]/.test(value))
            value = "'" + value;
          return csvCell(value);
        })
        .join(","),
    ),
  ].join("\r\n");
}
