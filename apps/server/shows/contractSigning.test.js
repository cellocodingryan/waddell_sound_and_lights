import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createContractSigningService, normalizeSignature, sha256, signatureDrawingDataUrl, SIGNING_CONSENT } from "./contractSigning.js";

test("signing requires a name, explicit consent, and a bounded nonempty drawing", () => {
  assert.deepEqual(normalizeSignature({ name: " Jane Doe ", method: "typed", consent: true }), { name: "Jane Doe", method: "typed", consent: SIGNING_CONSENT });
  for (const input of [
    { name: "", method: "typed", consent: true },
    { name: "Jane", method: "typed", consent: "true" },
    { name: "Jane", method: "image", consent: true },
    ...[[], [[[0.5, 0.5]]], [[[0, 0], [2, 2]]], [[[0, 0], [NaN, 1]]], [[[0, 0], ["<svg>", 1]]],
      [Array.from({ length: 3001 }, (_, i) => [i % 2, 0.5])]].map((strokes) => ({ name: "Jane", method: "drawn", consent: true, strokes })),
  ]) assert.throws(() => normalizeSignature(input), { status: 400 });
  const drawn = normalizeSignature({ name: "Jane", method: "drawn", consent: true, strokes: [[[0.1, 0.2], [0.8, 0.7]]] });
  const svg = Buffer.from(signatureDrawingDataUrl(drawn).split(",")[1], "base64").toString();
  assert.match(svg, /<polyline points="90,48 720,168"/);
  assert.doesNotMatch(svg, /script|href/);
});

test("render or database failures roll back signing and clean up partially saved files", async () => {
  const uploadRoot = await mkdtemp(path.join(os.tmpdir(), "contract-signing-failure-"));
  const row = { id: "request", show_id: "show", expires_at: new Date(Date.now() + 60000), document_snapshot: { number: "CTR-1" } };
  const queries = [];
  const client = {
    async query(sql) {
      queries.push(sql);
      if (sql.startsWith("select")) return { rows: [row] };
      if (sql.startsWith("insert")) throw new Error("storage row failed");
      return { rows: [] };
    },
    release() {},
  };
  const service = createContractSigningService({ uploadRoot, db: { connect: async () => client } });
  try {
    await assert.rejects(service.sign("a".repeat(64), { name: "Jane", method: "typed", consent: true }, {}, async () => Buffer.from("pdf")), /storage row failed/);
    assert.equal(queries.at(-1), "rollback");
    assert.deepEqual(await readdir(uploadRoot), []);
    await assert.rejects(service.sign("a".repeat(64), { name: "Jane", method: "typed", consent: true }, {}, async () => { throw new Error("render failed"); }), /render failed/);
    assert.equal(queries.at(-1), "rollback");
    assert.deepEqual(await readdir(uploadRoot), []);
  } finally { await rm(uploadRoot, { recursive: true, force: true }); }
});

test("invalid and expired bearer links cannot be read", async () => {
  const service = createContractSigningService({ db: { query: async (_sql, params) => {
    assert.equal(params[0], sha256("a".repeat(64)));
    return { rows: [{ expires_at: "2000-01-01T00:00:00Z" }] };
  } } });
  await assert.rejects(service.getRequest("invalid"), { status: 404 });
  await assert.rejects(service.getRequest("a".repeat(64)), { status: 410 });
});
