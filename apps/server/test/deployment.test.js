import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile, rm, readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";

const deployScript = await readFile(new URL("../../../copy-to-server.sh", import.meta.url), "utf8");
const quote = (value) => `'${value.replaceAll("'", `'"'"'`)}'`;
async function simulate(failure) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "wsl-deploy-"));
  try {
    const bin = path.join(dir, "bin");
    const remote = path.join(dir, "remote checkout's directory");
    const log = path.join(dir, "commands.jsonl");
    await mkdir(bin);
    await mkdir(path.join(remote, "apps/server"), { recursive: true });
    await writeFile(path.join(remote, "apps/server/schema.sql"), "select 1;\n");
    await writeFile(path.join(dir, "deploy.sh"), deployScript);
    await writeFile(path.join(dir, ".env"), `REMOTE_HOST=test-host\nREMOTE_PATH=${quote(remote)}\n`);
    const stub = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const tool = path.basename(process.argv[1]);
const args = process.argv.slice(2);
fs.appendFileSync(process.env.DEPLOY_TEST_LOG, JSON.stringify({ tool, args, cwd: process.cwd() }) + '\\n');
if (tool === 'docker') {
  const command = args.join(' ');
  const stage = args.includes('build') ? 'build' : command.includes('pg_dump') ? 'backup' : command.includes('upgrade-schema.mjs') ? 'migration' : args.includes('up') ? 'health' : '';
  if (stage === process.env.DEPLOY_TEST_FAIL) { console.error('simulated ' + stage + ' failure'); process.exit(7); }
  if (stage === 'backup') process.stdout.write('PGDMP-test-backup');
}
process.exit(0);
`;
    for (const name of ["docker", "ssh", "rsync"]) await writeFile(path.join(bin, name), stub, { mode: 0o755 });
    await writeFile(path.join(bin, "ssh"), '#!/usr/bin/env bash\nexec bash -c "$2"\n', { mode: 0o755 });
    await writeFile(log, "");
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, DEPLOY_TEST_LOG: log, DEPLOY_TEST_FAIL: failure ?? "none" };
    delete env.NODE_TEST_CONTEXT;
    const result = spawnSync("bash", [path.join(dir, "deploy.sh")], {
      encoding: "utf8", env, timeout: 15_000,
    });
    const commands = (await readFile(log, "utf8")).trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
    const backups = await readdir(path.join(remote, "ops/backups")).catch(() => []);
    return { ...result, commands, backups, remote };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("deployment builds first, backs up, applies only additive schema changes, and waits for health in the configured directory", async () => {
  const result = await simulate();
  assert.equal(result.status, 0, result.stderr);
  const docker = result.commands.filter((entry) => entry.tool === "docker");
  assert.deepEqual(docker.map((entry) => entry.args[3]), ["build", "stop", "exec", "run", "up"]);
  assert.ok(docker.every((entry) => entry.cwd === result.remote));
  assert.equal(docker[3].args.at(-1), "apps/server/scripts/upgrade-schema.mjs");
  assert.ok(!docker.some((entry) => entry.args.some((arg) => arg.includes("psql"))), "historical SQL is never replayed");
  assert.ok(docker[4].args.includes("--wait"));
  assert.equal(result.backups.length, 1);
  assert.match(result.stdout, /Deployment complete/);
});

for (const failure of ["build", "backup", "migration", "health"]) {
  test(`a failed deployment at ${failure} does not report success or continue to later stages`, async () => {
    const result = await simulate(failure);
    assert.equal(result.status, 7, result.stderr);
    assert.doesNotMatch(result.stdout, /Deployment complete/);
    const docker = result.commands.filter((entry) => entry.tool === "docker");
    const stages = docker.map((entry) => entry.args.join(" "));
    if (failure === "build") {
      assert.equal(docker.length, 1);
      assert.equal(result.backups.length, 0);
    } else if (failure === "backup" || failure === "migration") {
      assert.ok(stages.some((entry) => entry.endsWith("start app")), "previous container is restarted");
      assert.ok(!stages.some((entry) => entry.includes(" up ")), "new app is never started");
      if (failure === "backup") assert.ok(!stages.some((entry) => entry.includes("upgrade-schema.mjs")));
    } else {
      assert.match(result.stderr, /Application startup failed/);
      assert.equal(result.backups.length, 1);
    }
  });
}
