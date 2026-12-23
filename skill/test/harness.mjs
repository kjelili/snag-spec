import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function sandbox(cliPath, prefix = "skill-") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const store = path.join(dir, "store.json");
  const cli = (args, input) => {
    const r = spawnSync(process.execPath, [cliPath, "--store", store, ...args], { encoding: "utf8", input, cwd: dir });
    return { code: r.status, out: r.stdout, err: r.stderr, json: () => JSON.parse(r.stdout) };
  };
  return { dir, store, cli };
}

export function assertNoNetwork(assert, files) {
  for (const file of files) {
    const src = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(src, /\bfetch\(|node:https?|node:net|node:dgram|child_process|XMLHttpRequest|WebSocket|eval\(|new Function\(/, file);
  }
}
