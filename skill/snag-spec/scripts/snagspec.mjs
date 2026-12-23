#!/usr/bin/env node
/**
 * Snag-to-Spec CLI — defect register, contract-topic mapping and instruction drafts.
 * Zero dependencies (Node 18.17+). One local JSON file. No network. No contract text.
 */
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import * as core from "./lib/core.mjs";
import { fail, isDirectRun, mainWrapper, mdCell, readStore, readTextArg, resolveStore, writeOutput, writeStore } from "./lib/store.mjs";

const DEFAULT_STORE = ".snagspec/register.json";
const EMPTY = { version: 1, active: null, projects: [] };

const HELP = `Snag-to-Spec — defect register and contract instruction drafts

Usage: node snagspec.mjs <command> [options]

Project & contract
  project init  --name N --form "JCT SBC/Q 2016" [--issuer-role R] [--kind instruction|notification]
  project list | project use <id|name>
  topics                                   contract topics and your clause mapping
  clauses set   <topic> <clause ref> [--note T]   e.g. clauses set defective_work 3.18
  clauses unset <topic>
Snags
  classify      --text "description"       preview type, severity, topics, variation signals
  snag add      --title T --description D [--location L] [--trade T] [--severity low|med|high|critical]
                [--type KEY] [--photo PATH ...] [--raised-by NAME]
  snag list     [--status S] [--severity S] [--location TEXT]
  snag show     <id>
  snag update   <id> [--status S] [--severity S] [--type KEY] [--location L] [--note T]
  overdue                                  instructed snags past their remedy date
Documents
  draft         <snagId> [<snagId> ...] [--date YYYY-MM-DD] [--kind instruction|notification] [--out FILE]
                saves a numbered DRAFT; nothing is marked as issued
  doc list | doc show <ref>
  doc revise    <ref> --text @file.md      replace a draft's wording (after you edit it)
  doc issue     <ref> --confirm [--date YYYY-MM-DD]   record that it was issued; sets remedy due dates
Output
  register      [--out FILE.md] [--all]    schedule of defects (open items unless --all)
  export        --out FILE.json | import FILE.json

Global: --store PATH (default ./${DEFAULT_STORE} or $SNAGSPEC_STORE), --project ID, --json, --today YYYY-MM-DD
`;

function findProject(store, key) {
  const k = key ?? store.active;
  if (!k) fail("No project. Create one with `project init --name ... --form ...`.");
  const p = store.projects.find((x) => x.id === k) ?? store.projects.find((x) => x.name.toLowerCase() === String(k).toLowerCase());
  if (!p) fail(`Project not found: ${k}`);
  return p;
}

function findSnag(p, id) {
  const s = p.snags.find((x) => x.id.toLowerCase() === String(id ?? "").toLowerCase());
  if (!s) fail(`Snag not found: ${id}. Run \`snag list\`.`);
  return s;
}

function findDoc(p, ref) {
  const d = p.documents.find((x) => x.ref.toLowerCase() === String(ref ?? "").toLowerCase());
  if (!d) fail(`Document not found: ${ref}. Run \`doc list\`.`);
  return d;
}

const MIME = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".heic": "image/heic", ".webp": "image/webp", ".pdf": "application/pdf" };
function describePhoto(p) {
  const abs = path.resolve(p);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) fail(`Photo not found: ${p}`);
  return { filename: path.basename(abs), path: abs, mimetype: MIME[path.extname(abs).toLowerCase()] ?? "application/octet-stream", size: fs.statSync(abs).size };
}

function renderSnag(s, today) {
  const overdue = core.isOverdue(s, today) ? " OVERDUE" : "";
  return `${s.id} [${s.severity}] ${s.title}${s.location ? ` — ${s.location}` : ""} · ${s.status}${s.dueDate ? ` (due ${s.dueDate}${overdue})` : ""} · ${s.defectTypeName}`;
}

function setStatus(s, status, note, stamp) {
  if (!core.STATUSES.includes(status)) fail(`status must be one of ${core.STATUSES.join(", ")}`);
  if (status === "closed" && !["verified"].includes(s.status)) fail("Only verified snags can be closed. Mark it verified first (after inspection).");
  if (status === "verified" && s.status !== "rectified") fail("A snag must be rectified before it can be verified.");
  s.status = status;
  s.history.push({ at: stamp, status, note: note ?? "" });
}

function buildRegister(p, today, all) {
  const order = { critical: 0, high: 1, med: 2, low: 3 };
  const list = p.snags.filter((s) => all || !["closed"].includes(s.status)).sort((a, b) => order[a.severity] - order[b.severity] || a.id.localeCompare(b.id));
  const counts = core.STATUSES.map((st) => `${st} ${p.snags.filter((s) => s.status === st).length}`).join(" · ");
  const overdue = p.snags.filter((s) => core.isOverdue(s, today));
  const { missing } = core.clauseRefs([...new Set(p.snags.flatMap((s) => s.topics))], p.clauseMap);
  return [
    `# Schedule of Defects — ${p.name}`,
    "",
    `Contract: ${p.contractForm} · Generated ${today} · ${counts}`,
    overdue.length ? `\n**${overdue.length} overdue:** ${overdue.map((s) => s.id).join(", ")}` : "",
    "",
    "| Ref | Severity | Location | Defect | Type | Status | Due | Instructed by |",
    "|---|---|---|---|---|---|---|---|",
    ...list.map((s) => `| ${s.id} | ${s.severity} | ${mdCell(s.location || "—")} | ${mdCell(s.title)} | ${mdCell(s.defectTypeName)} | ${s.status}${core.isOverdue(s, today) ? " ⚠" : ""} | ${s.dueDate ?? "—"} | ${s.instructionIds.join(", ") || "—"} |`),
    "",
    "## Items needing a decision",
    "",
    ...(() => {
      const flagged = list.filter((s) => s.variationSignals.length);
      return flagged.length ? flagged.map((s) => `- **${s.id}** — possible variation / other responsibility: ${s.variationSignals.join("; ")}`) : ["_None flagged._"];
    })(),
    "",
    missing.length ? `## Clause map gaps\n\nThese topics have no clause reference yet: ${missing.map((m) => `\`${m}\``).join(", ")}. Add them with \`clauses set\`.\n` : "",
    "_Draft register for contract administration. Clause references are as mapped by the project team; verify against the executed contract._"
  ].join("\n");
}

export function run(argv, { stdout = process.stdout } = {}) {
  const { values: o, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      store: { type: "string" }, project: { type: "string" }, json: { type: "boolean", default: false }, help: { type: "boolean", short: "h", default: false },
      today: { type: "string" }, name: { type: "string" }, form: { type: "string" }, "issuer-role": { type: "string" }, kind: { type: "string" },
      note: { type: "string" }, text: { type: "string" }, title: { type: "string" }, description: { type: "string" }, location: { type: "string" },
      trade: { type: "string" }, severity: { type: "string" }, type: { type: "string" }, photo: { type: "string", multiple: true }, "raised-by": { type: "string" },
      status: { type: "string" }, date: { type: "string" }, out: { type: "string" }, confirm: { type: "boolean", default: false }, all: { type: "boolean", default: false }
    }
  });
  const [command, sub, ...rest] = positionals;
  const out = (text, data) => stdout.write(`${o.json ? JSON.stringify(data ?? text, null, 2) : text}\n`);
  if (o.help || !command || command === "help") return out(HELP, { help: HELP });

  const today = o.today ?? new Date().toISOString().slice(0, 10);
  if (!core.isIsoDate(today)) fail("--today must be YYYY-MM-DD.");
  const stamp = o.today ? `${today}T12:00:00.000Z` : new Date().toISOString();
  const storePath = resolveStore(o.store, "SNAGSPEC_STORE", DEFAULT_STORE);
  const store = readStore(storePath, EMPTY);
  if (!Array.isArray(store.projects)) fail("Data file has no projects array.");
  const save = () => writeStore(storePath, store);
  if (o.kind && !["instruction", "notification"].includes(o.kind)) fail("--kind must be instruction or notification.");

  switch (command) {
    case "project": {
      if (sub === "init") {
        const name = String(o.name ?? "").trim();
        const form = String(o.form ?? "").trim();
        if (!name || !form) fail('project init needs --name and --form (e.g. --form "JCT DB 2016").');
        const family = core.contractFamily(form);
        const p = {
          id: randomUUID().slice(0, 8), name, contractForm: form, family,
          issuerRole: o["issuer-role"] ?? core.defaultIssuerRole(family), documentKind: o.kind ?? core.defaultDocumentKind(family),
          clauseMap: {}, snags: [], documents: [], counters: { snag: 0, doc: 0 }, createdAt: stamp
        };
        store.projects.push(p);
        store.active = p.id;
        save();
        return out(`Created ${p.name} (${form}; ${family}). Documents: ${p.documentKind}s from the ${p.issuerRole}. Next: map clause references with \`clauses set\` (see \`topics\`).`, { project: p });
      }
      if (sub === "list") return out(store.projects.map((p) => `${p.id === store.active ? "*" : " "} ${p.id} ${p.name} — ${p.contractForm}, ${p.snags.length} snag(s)`).join("\n") || "No projects.", { projects: store.projects.map(({ snags, documents, ...p }) => p) });
      if (sub === "use") {
        const p = findProject(store, rest[0]);
        store.active = p.id;
        save();
        return out(`Active project: ${p.name}`, { active: p.id });
      }
      return fail("project needs init, list or use.");
    }
    case "topics": {
      const p = store.active ? findProject(store, o.project) : null;
      const rows = Object.entries(core.TOPICS).map(([k, label]) => `${k.padEnd(28)} ${(p?.clauseMap[k]?.ref ?? "—").padEnd(10)} ${label}`);
      return out(`${"topic".padEnd(28)} ${"clause".padEnd(10)} meaning\n${rows.join("\n")}`, { topics: core.TOPICS, clauseMap: p?.clauseMap ?? {} });
    }
    case "clauses": {
      const p = findProject(store, o.project);
      if (sub === "set") {
        const [topic, ...refParts] = rest;
        if (!core.TOPICS[topic]) fail(`Unknown topic "${topic}". Run \`topics\`.`);
        const ref = refParts.join(" ").trim();
        if (!ref || ref.length > 40) fail("Give a clause reference of up to 40 characters, e.g. 3.18 or 2.38.1.");
        p.clauseMap[topic] = { ref, note: String(o.note ?? "").slice(0, 300) };
        save();
        return out(`Mapped ${topic} → clause ${ref}.`, { clauseMap: p.clauseMap });
      }
      if (sub === "unset") {
        delete p.clauseMap[rest[0]];
        save();
        return out(`Removed mapping for ${rest[0]}.`, { clauseMap: p.clauseMap });
      }
      return out(Object.entries(p.clauseMap).map(([k, v]) => `${k} → ${v.ref}${v.note ? ` (${v.note})` : ""}`).join("\n") || "No clauses mapped yet.", { clauseMap: p.clauseMap });
    }
    case "classify": {
      const text = readTextArg(o.text ?? "");
      if (!text) fail("classify needs --text.");
      const c = core.classifyDefect(text);
      const topics = core.topicsFor(c.type?.category);
      const v = core.variationSignals(text);
      return out(
        [`Type: ${c.type ? `${c.type.name} [${c.type.key}]` : "unclassified"} (confidence ${c.confidence}${c.hits.length ? `; matched: ${c.hits.join(", ")}` : ""})`, c.alternative ? `Runner-up: ${c.alternative.name} [${c.alternative.key}]` : "", `Default severity: ${c.type?.defaultSeverity ?? "med"}`, `Contract topics: ${topics.join(", ")}`, `Variation signals: ${v.join("; ") || "none"}`].filter(Boolean).join("\n"),
        { ...c, topics, variationSignals: v }
      );
    }
    case "snag": {
      const p = findProject(store, o.project);
      if (sub === "add") {
        p.counters.snag += 1;
        const snag = core.buildSnag({ id: `SN-${String(p.counters.snag).padStart(3, "0")}`, title: o.title, description: readTextArg(o.description ?? ""), location: o.location, trade: o.trade, severity: o.severity, typeKey: o.type, photos: (o.photo ?? []).map(describePhoto), raisedBy: o["raised-by"], now: new Date(stamp) });
        p.snags.push(snag);
        save();
        const lowConf = snag.classification.method === "keywords" && snag.classification.confidence < 0.6;
        return out(
          [`Raised ${renderSnag(snag, today)}`, `Topics: ${snag.topics.join(", ")}`, lowConf ? `Classification is uncertain (${snag.classification.confidence}). Confirm with --type via \`snag update\`.` : "", snag.variationSignals.length ? `⚠ Possible variation / other responsibility: ${snag.variationSignals.join("; ")}` : ""].filter(Boolean).join("\n"),
          { snag }
        );
      }
      if (sub === "list") {
        let list = p.snags;
        if (o.status) list = list.filter((s) => s.status === o.status);
        if (o.severity) list = list.filter((s) => s.severity === core.normalizeSeverity(o.severity));
        if (o.location) list = list.filter((s) => s.location.toLowerCase().includes(o.location.toLowerCase()));
        return out(list.map((s) => renderSnag(s, today)).join("\n") || "No snags.", { snags: list });
      }
      if (sub === "show") {
        const s = findSnag(p, rest[0]);
        return out(
          [renderSnag(s, today), s.description, `Type: ${s.defectTypeName} (${s.classification.method}, ${s.classification.confidence})`, `Topics: ${s.topics.join(", ")}`, `Variation signals: ${s.variationSignals.join("; ") || "none"}`, `Photos: ${s.photos.map((x) => x.filename).join(", ") || "none"}`, "History:", ...s.history.map((h) => `  ${h.at.slice(0, 10)} ${h.status}${h.note ? ` — ${h.note}` : ""}`)].join("\n"),
          { snag: s }
        );
      }
      if (sub === "update") {
        const s = findSnag(p, rest[0]);
        if (o.type) {
          const t = core.DEFECT_TYPES.find((d) => d.key === o.type) ?? fail(`Unknown type. Types: ${core.DEFECT_TYPES.map((d) => d.key).join(", ")}`);
          Object.assign(s, { defectType: t.key, defectTypeName: t.name, category: t.category, topics: core.topicsFor(t.category), classification: { ...s.classification, method: "user", confidence: 1 } });
        }
        if (o.severity) s.severity = core.normalizeSeverity(o.severity);
        if (o.location !== undefined) s.location = o.location.slice(0, 160);
        if (o.status) setStatus(s, o.status, o.note, stamp);
        else if (o.note) s.history.push({ at: stamp, status: s.status, note: o.note });
        save();
        return out(`Updated ${renderSnag(s, today)}`, { snag: s });
      }
      return fail("snag needs add, list, show or update.");
    }
    case "overdue": {
      const p = findProject(store, o.project);
      const list = p.snags.filter((s) => core.isOverdue(s, today));
      return out(list.map((s) => renderSnag(s, today)).join("\n") || "Nothing overdue.", { snags: list });
    }
    case "draft": {
      const p = findProject(store, o.project);
      const ids = [sub, ...rest].filter(Boolean);
      if (!ids.length) fail("draft needs one or more snag ids.");
      const snags = ids.map((id) => findSnag(p, id));
      const closed = snags.filter((s) => ["rectified", "verified", "closed"].includes(s.status));
      if (closed.length) fail(`Already rectified or closed: ${closed.map((s) => s.id).join(", ")}`);
      const date = o.date ?? today;
      if (!core.isIsoDate(date)) fail("--date must be YYYY-MM-DD.");
      p.counters.doc += 1;
      const prefix = (o.kind ?? p.documentKind) === "notification" ? "DN" : "AI";
      const ref = `${prefix}-${String(p.counters.doc).padStart(3, "0")}`;
      const d = core.draftDocument({ project: p, snags, number: ref, date, kind: o.kind });
      const doc = { ref, kind: d.kind, status: "draft", snagIds: snags.map((s) => s.id), date, text: d.text, remedyDays: d.remedyDays, dueDate: d.dueDate, missingTopics: d.missingTopics, createdAt: stamp };
      p.documents.push(doc);
      save();
      if (o.out) writeOutput(o.out, d.text);
      const warn = d.missingTopics.length ? `\n⚠ No clause reference mapped for: ${d.missingTopics.join(", ")} — the draft shows a placeholder. Use \`clauses set\` and re-draft, or edit the text.` : "";
      return out(`${o.out ? `Wrote ${path.resolve(o.out)}\n` : ""}Saved DRAFT ${ref} for ${doc.snagIds.join(", ")} (remedy ${d.remedyDays} working day(s)).${warn}\n\n${o.out ? "" : d.text}`, { document: doc });
    }
    case "doc": {
      const p = findProject(store, o.project);
      if (sub === "list") return out(p.documents.map((d) => `${d.ref} ${d.kind} — ${d.status} — ${d.snagIds.join(", ")} — ${d.date}`).join("\n") || "No documents.", { documents: p.documents.map(({ text, ...d }) => d) });
      if (sub === "show") {
        const d = findDoc(p, rest[0]);
        return out(d.text, { document: d });
      }
      if (sub === "revise") {
        const d = findDoc(p, rest[0]);
        if (d.status !== "draft") fail(`${d.ref} has been issued and cannot be changed. Draft a new document instead.`);
        const text = readTextArg(o.text ?? "");
        if (!text?.trim()) fail("revise needs --text @file or text.");
        d.text = text.slice(0, 20000);
        d.revisedAt = stamp;
        save();
        return out(`Revised ${d.ref}.`, { document: d });
      }
      if (sub === "issue") {
        const d = findDoc(p, rest[0]);
        if (d.status !== "draft") fail(`${d.ref} is already ${d.status}.`);
        if (!o.confirm) fail(`Issuing records ${d.ref} as formally issued and starts the remedy clock. Re-run with --confirm once it has actually been issued.`);
        const date = o.date ?? today;
        if (!core.isIsoDate(date)) fail("--date must be YYYY-MM-DD.");
        d.status = "issued";
        d.issuedAt = date;
        d.dueDate = core.addWorkingDays(date, d.remedyDays);
        for (const id of d.snagIds) {
          const s = findSnag(p, id);
          s.instructionIds = [...new Set([...s.instructionIds, d.ref])];
          s.dueDate = d.dueDate;
          if (s.status === "open" || s.status === "disputed") setStatus(s, "instructed", `${d.ref} issued`, stamp);
        }
        save();
        return out(`Recorded ${d.ref} as issued on ${date}. Remedy due ${d.dueDate} for ${d.snagIds.join(", ")}.`, { document: d });
      }
      return fail("doc needs list, show, revise or issue.");
    }
    case "register": {
      const p = findProject(store, o.project);
      const md = buildRegister(p, today, o.all);
      if (o.out) return out(`Wrote ${writeOutput(o.out, md)}`, { file: o.out });
      return out(md, { markdown: md });
    }
    case "export": {
      const p = findProject(store, o.project);
      if (!o.out) fail("export needs --out FILE.json");
      return out(`Wrote ${writeOutput(o.out, JSON.stringify(p, null, 2))}`, { file: o.out });
    }
    case "import": {
      if (!sub) fail("import needs a file.");
      let p;
      try {
        p = JSON.parse(fs.readFileSync(sub, "utf8"));
      } catch (error) {
        fail(`Cannot read ${sub}: ${error.message}`);
      }
      if (!p?.name || !p?.contractForm || !Array.isArray(p.snags)) fail("Not a Snag-to-Spec project export.");
      if (store.projects.some((x) => x.id === p.id)) p.id = randomUUID().slice(0, 8);
      p.documents = Array.isArray(p.documents) ? p.documents : [];
      p.clauseMap = p.clauseMap ?? {};
      p.counters = p.counters ?? { snag: p.snags.length, doc: p.documents.length };
      store.projects.push(p);
      store.active = p.id;
      save();
      return out(`Imported ${p.name} with ${p.snags.length} snag(s).`, { project: p.id });
    }
    default:
      fail(`Unknown command "${command}". Run with --help.`);
  }
  return undefined;
}

if (isDirectRun(import.meta.url, fileURLToPath)) mainWrapper(run, core.ValidationError);
