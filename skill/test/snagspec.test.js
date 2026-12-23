import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sandbox, assertNoNetwork } from "./harness.mjs";
import * as core from "../snag-spec/scripts/lib/core.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../snag-spec");
const CLI = path.join(ROOT, "scripts/snagspec.mjs");

test("classification uses whole words and prefers phrases", () => {
  assert.equal(core.classifyDefect("Fire stopping missing around service penetration").type.key, "fire-stopping");
  assert.equal(core.classifyDefect("FD30 door closer not fitted").type.key, "fire-doors");
  assert.equal(core.classifyDefect("Leaking pipe under sink").type.key, "water-ingress");
  assert.equal(core.classifyDefect("refinished skirting").type, null, "'finish' must not match inside 'refinished'");
});

test("variation signals", () => {
  assert.ok(core.variationSignals("Extra sockets: client asked, not shown on drawings").length >= 2);
  assert.deepEqual(core.variationSignals("Paint scuffed in corridor"), []);
});

test("contract family defaults", () => {
  assert.equal(core.contractFamily("JCT SBC/Q 2016"), "JCT");
  assert.equal(core.contractFamily("NEC4 ECC Option A"), "NEC");
  assert.equal(core.defaultDocumentKind("NEC"), "notification");
  assert.equal(core.defaultIssuerRole("JCT"), "Architect/Contract Administrator");
});

test("working days skip weekends", () => {
  assert.equal(core.addWorkingDays("2026-03-13", 1), "2026-03-16"); // Fri -> Mon
  assert.equal(core.addWorkingDays("2026-03-10", 7), "2026-03-19");
});

test("drafts never invent clause numbers", () => {
  const snag = core.buildSnag({ id: "SN-001", title: "Crack", description: "Structural crack in slab", now: new Date("2026-03-10T00:00:00Z") });
  const p = { name: "P", contractForm: "JCT DB 2016", clauseMap: {} };
  const d = core.draftDocument({ project: p, snags: [snag], number: "AI-001", date: "2026-03-10" });
  assert.match(d.text, /\[clause reference — confirm against your contract\]/);
  assert.doesNotMatch(d.text, /clause \d/);
  assert.match(d.text, /DRAFT/);
  const mapped = core.draftDocument({ project: { ...p, clauseMap: { defective_work: { ref: "X.1" } } }, snags: [snag], number: "AI-002", date: "2026-03-10" });
  assert.match(mapped.text, /pursuant to clause X\.1 of the contract/);
  assert.equal(mapped.remedyDays, 3);
});

test("CLI lifecycle with guardrails", () => {
  const { dir, cli } = sandbox(CLI, "snag-");
  const T = ["--today", "2026-03-10"];
  assert.match(cli(["snag", "list"]).err, /No project/);
  cli(["project", "init", "--name", "Riverside", "--form", "NEC4 ECC", ...T]);
  assert.match(cli(["clauses", "set", "nonsense", "1.1"]).err, /Unknown topic/);
  cli(["clauses", "set", "defective_work", "Z9"]);
  const add = cli(["snag", "add", "--title", "Leak", "--description", "Water ingress at roof outlet", "--location", "Roof", "--json", ...T]).json();
  assert.equal(add.snag.id, "SN-001");
  assert.equal(add.snag.severity, "high");
  const draft = cli(["draft", "SN-001", "--json", ...T]).json().document;
  assert.equal(draft.ref, "DN-001");
  assert.equal(draft.status, "draft");
  assert.match(draft.text, /NOTIFICATION OF DEFECT/);
  assert.equal(cli(["snag", "show", "SN-001", "--json"]).json().snag.status, "open", "drafting does not change status");
  assert.match(cli(["doc", "issue", "DN-001"]).err, /--confirm/);
  const edited = path.join(dir, "e.md");
  fs.writeFileSync(edited, "Edited wording");
  assert.match(cli(["doc", "revise", "DN-001", "--text", `@${edited}`]).out, /Revised/);
  assert.match(cli(["doc", "issue", "DN-001", "--confirm", ...T]).out, /Remedy due 2026-03-13/);
  assert.match(cli(["doc", "revise", "DN-001", "--text", "x"]).err, /cannot be changed/);
  assert.match(cli(["overdue", "--today", "2026-03-20"]).out, /SN-001/);
  assert.match(cli(["snag", "update", "SN-001", "--status", "closed"]).err, /verified first/);
  cli(["snag", "update", "SN-001", "--status", "rectified", "--note", "Outlet resealed"]);
  cli(["snag", "update", "SN-001", "--status", "verified"]);
  assert.match(cli(["snag", "update", "SN-001", "--status", "closed"]).out, /closed/);
  assert.match(cli(["draft", "SN-001"]).err, /Already rectified or closed/);
  const reg = cli(["register", "--all", ...T]).out;
  assert.match(reg, /# Schedule of Defects — Riverside/);
  const file = path.join(dir, "x.json");
  cli(["export", "--out", file]);
  const other = sandbox(CLI, "snag-");
  assert.match(other.cli(["import", file]).out, /Imported Riverside with 1 snag/);
});

test("variation-flagged snags are listed for decision", () => {
  const { cli } = sandbox(CLI, "snag-");
  cli(["project", "init", "--name", "P", "--form", "JCT IC 2016"]);
  const r = cli(["snag", "add", "--title", "Sockets", "--description", "Client asked for extra sockets not shown on drawings"]);
  assert.match(r.out, /Possible variation/);
  assert.match(cli(["register"]).out, /Items needing a decision[\s\S]*SN-001/);
});

test("no network or code execution primitives", () => {
  assertNoNetwork(assert, [CLI, path.join(ROOT, "scripts/lib/core.mjs"), path.join(ROOT, "scripts/lib/store.mjs")]);
});
