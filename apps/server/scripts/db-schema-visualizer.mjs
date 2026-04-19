import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../../..");
const defaultSchemaPath = path.join(repoRoot, "apps/server/schema.sql");
const defaultOutputPath = path.join(repoRoot, "docs/db-schema.svg");

const schemaPath = path.resolve(process.argv[2] || defaultSchemaPath);
const outputPath = path.resolve(process.argv[3] || defaultOutputPath);

const KEYWORDS = new Set([
  "primary",
  "not",
  "null",
  "default",
  "unique",
  "check",
  "references",
  "constraint",
  "generated",
  "collate",
]);

function stripComments(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/--.*$/gm, "");
}

function splitTopLevel(input) {
  const parts = [];
  let start = 0;
  let depth = 0;
  let quote = null;

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    const prev = input[i - 1];

    if ((char === "'" || char === '"') && prev !== "\\") {
      quote = quote === char ? null : quote || char;
    }

    if (quote) continue;
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;

    if (char === "," && depth === 0) {
      parts.push(input.slice(start, i).trim());
      start = i + 1;
    }
  }

  const tail = input.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

function parseColumn(definition) {
  const normalized = definition.replace(/\s+/g, " ").trim();
  const lower = normalized.toLowerCase();

  if (!normalized || lower.startsWith("constraint ") || lower.startsWith("unique ") || lower.startsWith("primary key")) {
    return null;
  }

  const nameMatch = normalized.match(/^"?([a-zA-Z_][\w]*)"?\s+(.+)$/);
  if (!nameMatch) return null;

  const [, name, rest] = nameMatch;
  const tokens = rest.split(" ");
  const typeTokens = [];

  for (const token of tokens) {
    const cleanToken = token.toLowerCase().replace(/[,()]/g, "");
    if (KEYWORDS.has(cleanToken)) break;
    typeTokens.push(token);
  }

  const reference = normalized.match(/references\s+"?([a-zA-Z_][\w]*)"?\s*\(\s*"?([a-zA-Z_][\w]*)"?\s*\)/i);

  return {
    name,
    type: typeTokens.join(" ") || "unknown",
    isPrimary: /\bprimary\s+key\b/i.test(normalized),
    isRequired: /\bnot\s+null\b/i.test(normalized),
    isUnique: /\bunique\b/i.test(normalized),
    reference: reference
      ? {
          table: reference[1],
          column: reference[2],
        }
      : null,
  };
}

function parseSchema(sql) {
  const cleaned = stripComments(sql);
  const tables = [];
  const createTablePattern = /create\s+table\s+(?:if\s+not\s+exists\s+)?"?([a-zA-Z_][\w]*)"?\s*\(([\s\S]*?)\);/gi;

  for (const match of cleaned.matchAll(createTablePattern)) {
    const [, name, body] = match;
    const columns = splitTopLevel(body).map(parseColumn).filter(Boolean);
    tables.push({ name, columns });
  }

  const relations = tables.flatMap((table) =>
    table.columns
      .filter((column) => column.reference)
      .map((column) => ({
        fromTable: table.name,
        fromColumn: column.name,
        toTable: column.reference.table,
        toColumn: column.reference.column,
      }))
  );

  return { tables, relations };
}

function tableHeight(table) {
  return 56 + table.columns.length * 26;
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function layoutTables(tables) {
  const positions = new Map();
  const width = 340;
  const gapX = 130;
  const gapY = 34;
  const columns = 2;

  tables.forEach((table, index) => {
    const col = index % columns;
    const previousRows = tables.filter((_, tableIndex) => tableIndex < index && tableIndex % columns === col);
    const y = 110 + previousRows.reduce((sum, previous) => sum + tableHeight(previous) + gapY, 0);
    const x = 60 + col * (width + gapX);
    positions.set(table.name, { x, y, width, height: tableHeight(table) });
  });

  const maxHeight = Math.max(...Array.from(positions.values()).map((box) => box.y + box.height), 0) + 70;
  const maxWidth = 60 + columns * width + (columns - 1) * gapX + 60;

  return { positions, width: maxWidth, height: maxHeight };
}

function renderRelation(relation, positions, index, relations) {
  const from = positions.get(relation.fromTable);
  const to = positions.get(relation.toTable);
  if (!from || !to) return "";

  if (relation.fromTable === relation.toTable) {
    const y = from.y + 28 + index * 2;
    const right = from.x + from.width;
    const loopX = right + 48;

    return `
    <path d="M ${right} ${y} C ${loopX} ${y}, ${loopX} ${y + 70}, ${right} ${y + 70}" class="relation" marker-end="url(#arrow)" />
    <text x="${loopX}" y="${y + 42}" class="relation-label">${escapeXml(relation.fromColumn)} → ${escapeXml(relation.toColumn)}</text>
  `;
  }

  const siblingIndex = relations
    .slice(0, index)
    .filter(
      (candidate) =>
        candidate.fromTable === relation.fromTable &&
        candidate.toTable === relation.toTable
    ).length;
  const offset = siblingIndex * 26;
  const fromRight = from.x + from.width;
  const fromLeft = from.x;
  const toRight = to.x + to.width;
  const toLeft = to.x;
  const fromY = from.y + 28 + offset;
  const toY = to.y + 28 + offset;
  const leftToRight = from.x < to.x;
  const startX = leftToRight ? fromRight : fromLeft;
  const endX = leftToRight ? toLeft : toRight;
  const curve = leftToRight ? 58 : -58;

  return `
    <path d="M ${startX} ${fromY} C ${startX + curve} ${fromY}, ${endX - curve} ${toY}, ${endX} ${toY}" class="relation" marker-end="url(#arrow)" />
    <text x="${(startX + endX) / 2}" y="${(fromY + toY) / 2 - 8}" class="relation-label">${escapeXml(relation.fromColumn)} → ${escapeXml(relation.toColumn)}</text>
  `;
}

function renderTable(table, box) {
  const rows = table.columns
    .map((column, index) => {
      const y = box.y + 54 + index * 26;
      const badges = [
        column.isPrimary ? "PK" : "",
        column.reference ? "FK" : "",
        column.isRequired ? "NN" : "",
        column.isUnique ? "UQ" : "",
      ].filter(Boolean);

      return `
        <text x="${box.x + 18}" y="${y}" class="column-name">${escapeXml(column.name)}</text>
        <text x="${box.x + 152}" y="${y}" class="column-type">${escapeXml(column.type)}</text>
        <text x="${box.x + 292}" y="${y}" class="column-badges">${escapeXml(badges.join(" "))}</text>
      `;
    })
    .join("");

  return `
    <g class="table">
      <rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="10" class="table-card" />
      <rect x="${box.x}" y="${box.y}" width="${box.width}" height="38" rx="10" class="table-heading" />
      <text x="${box.x + 18}" y="${box.y + 25}" class="table-name">${escapeXml(table.name)}</text>
      ${rows}
    </g>
  `;
}

function renderSvg({ tables, relations }) {
  const { positions, width, height } = layoutTables(tables);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M 0 0 L 10 5 L 0 10 z" fill="#d8f3ff" />
    </marker>
    <style>
      .background { fill: #0a0a0a; }
      .title { fill: #ffffff; font: 700 26px Arial, sans-serif; }
      .subtitle { fill: rgba(255,255,255,0.68); font: 14px Arial, sans-serif; }
      .table-card { fill: #151515; stroke: rgba(255,255,255,0.2); stroke-width: 1.2; }
      .table-heading { fill: #263238; stroke: rgba(255,255,255,0.12); stroke-width: 1; }
      .table-name { fill: #ffffff; font: 700 15px Arial, sans-serif; }
      .column-name { fill: #ffffff; font: 600 13px Arial, sans-serif; }
      .column-type { fill: rgba(255,255,255,0.72); font: 12px Arial, sans-serif; }
      .column-badges { fill: #d8f3ff; font: 700 10px Arial, sans-serif; text-anchor: end; }
      .relation { fill: none; stroke: #d8f3ff; stroke-width: 2; stroke-opacity: 0.7; }
      .relation-label { fill: #d8f3ff; font: 11px Arial, sans-serif; text-anchor: middle; paint-order: stroke; stroke: #0a0a0a; stroke-width: 4px; stroke-linejoin: round; }
      .legend { fill: rgba(255,255,255,0.7); font: 12px Arial, sans-serif; }
    </style>
  </defs>
  <rect width="100%" height="100%" class="background" />
  <text x="60" y="48" class="title">Database Schema</text>
  <text x="60" y="74" class="subtitle">${escapeXml(path.relative(repoRoot, schemaPath))} • ${tables.length} tables • ${relations.length} relations</text>
  <text x="${width - 60}" y="74" class="legend" text-anchor="end">PK primary key • FK foreign key • NN required • UQ unique</text>
  ${relations.map((relation, index) => renderRelation(relation, positions, index, relations)).join("")}
  ${tables.map((table) => renderTable(table, positions.get(table.name))).join("")}
</svg>
`;
}

const sql = await readFile(schemaPath, "utf8");
const schema = parseSchema(sql);

if (schema.tables.length === 0) {
  throw new Error(`No CREATE TABLE statements found in ${schemaPath}`);
}

await mkdir(path.dirname(outputPath), { recursive: true });
await writeFile(outputPath, renderSvg(schema), "utf8");

console.log(`Generated ${path.relative(repoRoot, outputPath)} from ${path.relative(repoRoot, schemaPath)}`);
console.log(`Tables: ${schema.tables.map((table) => table.name).join(", ")}`);
console.log(
  `Relations: ${
    schema.relations.length
      ? schema.relations.map((relation) => `${relation.fromTable}.${relation.fromColumn} -> ${relation.toTable}.${relation.toColumn}`).join(", ")
      : "none"
  }`
);
