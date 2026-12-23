// Snag-to-Spec core: defect taxonomy, classification and instruction drafting.
// Pure functions: no storage, no network. Contains NO contract clause text —
// clause references come only from the user's own per-project clause map.

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ValidationError";
  }
}

export const SEVERITIES = ["low", "med", "high", "critical"];
/** Working days allowed to remedy, by severity (same as the app's template fallback). */
export const REMEDY_DAYS = Object.freeze({ low: 14, med: 7, high: 3, critical: 1 });
export const STATUSES = ["open", "instructed", "rectified", "verified", "closed", "disputed"];

/** Defect types — mirrors database/seed_data.sql in the web app. */
export const DEFECT_TYPES = Object.freeze([
  { key: "fire-stopping", name: "Fire stopping non-compliance", category: "compliance", defaultSeverity: "critical", keywords: ["fire stopping", "fire seal", "fire stop", "compartmentation", "penetration", "intumescent"] },
  { key: "fire-doors", name: "Compartmentation/doors/fire rating non-compliance", category: "compliance", defaultSeverity: "critical", keywords: ["fire door", "fire rating", "compartment", "fd30", "fd60", "door closer", "smoke seal"] },
  { key: "water-ingress", name: "Waterproofing/water ingress", category: "quality", defaultSeverity: "high", keywords: ["water ingress", "leak", "leaking", "damp", "waterproofing", "moisture", "water damage", "membrane"] },
  { key: "structural", name: "Structural cracking/movement", category: "safety", defaultSeverity: "high", keywords: ["structural", "crack", "cracking", "movement", "settlement", "deflection", "subsidence"] },
  { key: "mep-failure", name: "MEP functional failure", category: "quality", defaultSeverity: "high", keywords: ["mep", "mechanical", "electrical", "plumbing", "not working", "failure", "no power", "no heating", "tripping", "ventilation"] },
  { key: "spec-nonconformance", name: "Spec/drawing non-conformance", category: "quality", defaultSeverity: "med", keywords: ["not to spec", "not per drawing", "not as drawn", "wrong", "incorrect", "non-conforming", "different from specification"] },
  { key: "workmanship", name: "Workmanship finish defects", category: "quality", defaultSeverity: "med", keywords: ["finish", "finishing", "cosmetic", "appearance", "uneven", "scuff", "paint", "gap", "misaligned", "poor quality"] },
  { key: "incomplete", name: "Incomplete works", category: "incomplete", defaultSeverity: "med", keywords: ["incomplete", "missing", "not finished", "outstanding", "not installed", "not fitted"] },
  { key: "damage", name: "Damage to completed work", category: "damage", defaultSeverity: "med", keywords: ["damaged", "damage", "scratched", "dent", "dented", "broken", "chipped", "cracked tile"] },
  { key: "access-maintenance", name: "Access/maintenance non-compliance", category: "compliance", defaultSeverity: "med", keywords: ["access panel", "maintenance", "clearance", "no access", "cannot access", "inaccessible"] }
]);

/** Contract topics (not clause numbers). The user maps each to a clause in their own contract. */
export const TOPICS = Object.freeze({
  defective_work: "Work not in accordance with the contract / defective work",
  workmanship: "Standards of workmanship",
  materials: "Quality and standards of materials and goods",
  quality: "Quality requirements generally",
  statutory_compliance: "Compliance with statutory requirements",
  inspection_testing: "Inspection, opening up and testing",
  completion: "Completion obligations",
  practical_completion_support: "Practical completion / completion certificate conditions",
  protection_of_works: "Protection of the works",
  make_good_damage: "Making good damage",
  rectification_period: "Rectification / defects period",
  schedule_of_defects: "Schedule of defects",
  making_good: "Making good defects",
  instructions: "Power to issue instructions",
  removal_replacement: "Removal of non-compliant work, materials or goods",
  variation_risk: "Variations / changes and notification"
});

/** Category → topics (from the app's clause_service mapping, plus defects-period topics). */
export const CATEGORY_TOPICS = Object.freeze({
  compliance: ["statutory_compliance", "quality", "inspection_testing", "defective_work"],
  safety: ["statutory_compliance", "quality", "defective_work"],
  quality: ["workmanship", "materials", "quality", "defective_work"],
  incomplete: ["completion", "practical_completion_support"],
  damage: ["protection_of_works", "make_good_damage"]
});

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const keywordRe = (k) => new RegExp(`\\b${escapeRe(k).replace(/ /g, "\\s+")}\\b`, "i");

/**
 * Classify a snag description. Returns the best defect type, a confidence 0–1,
 * the matched keywords and runner-up. Deterministic; the agent may override.
 */
export function classifyDefect(text) {
  const t = String(text ?? "");
  const scored = DEFECT_TYPES.map((d) => {
    const hits = d.keywords.filter((k) => keywordRe(k).test(t));
    // Multi-word phrases are stronger evidence than single words.
    const score = hits.reduce((s, k) => s + (k.includes(" ") ? 2 : 1), 0);
    return { type: d, hits, score };
  })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || SEVERITIES.indexOf(b.type.defaultSeverity) - SEVERITIES.indexOf(a.type.defaultSeverity));
  if (!scored.length) return { type: null, confidence: 0, hits: [], alternative: null };
  const [best, second] = scored;
  const confidence = Math.min(0.95, 0.45 + best.score * 0.15 - (second && second.score === best.score ? 0.2 : 0));
  return { type: best.type, confidence: Number(confidence.toFixed(2)), hits: best.hits, alternative: second?.type ?? null };
}

const VARIATION_SIGNALS = [
  [/\bnot (shown|detailed|specified|on (the )?drawings?)\b/i, "Work may not be shown or specified in the contract documents"],
  [/\b(design|designer'?s?) (issue|error|change|omission|clash)\b|\bclash\b/i, "Possible design issue rather than workmanship"],
  [/\b(client|employer|tenant|end user)('s)? (request|change|asked|wants)\b/i, "Client-requested change"],
  [/\b(additional|extra|new) (work|item|requirement)s?\b/i, "Additional work beyond the original scope"],
  [/\b(spec(ification)?|drawings?) (unclear|ambiguous|conflict\w*|discrepanc\w*)\b|\bdiscrepanc\w*\b/i, "Discrepancy or ambiguity in the documents"],
  [/\bas (instructed|directed|agreed on site)\b/i, "Work may have been done as instructed"],
  [/\b(existing|by others|other contractor|third party|nsc|client'?s contractor)\b/i, "Cause may lie with existing fabric or others"]
];

/** Wording that suggests the item could be a variation or someone else's responsibility. */
export function variationSignals(text) {
  return VARIATION_SIGNALS.filter(([re]) => re.test(String(text ?? ""))).map(([, label]) => label);
}

export function topicsFor(category) {
  return CATEGORY_TOPICS[category] ?? ["defective_work", "quality"];
}

/** Contract family from a free-text contract form name. */
export function contractFamily(form) {
  const f = String(form ?? "").toUpperCase();
  if (/\bJCT\b/.test(f)) return "JCT";
  if (/\bNEC\d?\b|\bECC\b/.test(f)) return "NEC";
  if (/\bFIDIC\b/.test(f)) return "FIDIC";
  return "OTHER";
}

export function defaultIssuerRole(family) {
  return { JCT: "Architect/Contract Administrator", NEC: "Supervisor", FIDIC: "Engineer", OTHER: "Contract Administrator" }[family];
}

export function defaultDocumentKind(family) {
  return family === "NEC" ? "notification" : "instruction";
}

export function isIsoDate(v) {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Add working days (Mon–Fri). Public holidays are not known and must be checked by the user. */
export function addWorkingDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) left -= 1;
  }
  return d.toISOString().slice(0, 10);
}

export function normalizeSeverity(value, fallback = "med") {
  if (value === undefined || value === null || value === "") return fallback;
  const v = String(value).toLowerCase();
  const map = { medium: "med", m: "med", l: "low", h: "high", c: "critical" };
  const s = map[v] ?? v;
  if (!SEVERITIES.includes(s)) throw new ValidationError(`severity must be one of: ${SEVERITIES.join(", ")}`);
  return s;
}

/** Build a snag record from user input plus classification. */
export function buildSnag({ id, title, description, location = "", trade = "", severity, typeKey, photos = [], raisedBy = "", now = new Date() }) {
  const t = String(title ?? "").trim().slice(0, 160);
  const desc = String(description ?? "").trim().slice(0, 4000);
  if (!t) throw new ValidationError("title is required.");
  if (!desc) throw new ValidationError("description is required.");
  let type = null;
  let classification = { confidence: 0, hits: [], alternative: null, method: "none" };
  if (typeKey) {
    type = DEFECT_TYPES.find((d) => d.key === typeKey);
    if (!type) throw new ValidationError(`Unknown defect type "${typeKey}". Types: ${DEFECT_TYPES.map((d) => d.key).join(", ")}`);
    classification = { confidence: 1, hits: [], alternative: null, method: "user" };
  } else {
    const c = classifyDefect(`${t}. ${desc}`);
    type = c.type;
    classification = { confidence: c.confidence, hits: c.hits, alternative: c.alternative?.key ?? null, method: "keywords" };
  }
  const category = type?.category ?? "quality";
  const stamp = new Date(now).toISOString();
  return {
    id,
    title: t,
    description: desc,
    location: String(location).trim().slice(0, 160),
    trade: String(trade).trim().slice(0, 80),
    defectType: type?.key ?? "unclassified",
    defectTypeName: type?.name ?? "Unclassified defect",
    category,
    severity: normalizeSeverity(severity, type?.defaultSeverity ?? "med"),
    topics: topicsFor(category),
    variationSignals: variationSignals(`${t}. ${desc}`),
    classification,
    photos,
    raisedBy: String(raisedBy).trim().slice(0, 80),
    raisedAt: stamp,
    status: "open",
    dueDate: null,
    instructionIds: [],
    history: [{ at: stamp, status: "open", note: "Raised" }]
  };
}

/** Clause references for a set of topics from the project's clause map. */
export function clauseRefs(topics, clauseMap = {}) {
  const mapped = [];
  const missing = [];
  for (const topic of topics) {
    const entry = clauseMap[topic];
    if (entry?.ref) mapped.push({ topic, ref: entry.ref, note: entry.note ?? "" });
    else missing.push(topic);
  }
  return { mapped, missing };
}

const TITLES = {
  instruction: (role) => `${role.toUpperCase()}'S INSTRUCTION`,
  notification: () => "NOTIFICATION OF DEFECT"
};

/**
 * Draft an instruction / defect notification for one or more snags. Never invents
 * clause numbers: unmapped topics become a visible placeholder to complete.
 */
export function draftDocument({ project, snags, number, date, kind, issuerRole }) {
  if (!snags.length) throw new ValidationError("At least one snag is required.");
  const family = contractFamily(project.contractForm);
  const docKind = kind ?? project.documentKind ?? defaultDocumentKind(family);
  const role = issuerRole ?? project.issuerRole ?? defaultIssuerRole(family);
  const topics = [...new Set(snags.flatMap((s) => s.topics))];
  const { mapped, missing } = clauseRefs(topics, project.clauseMap);
  const basis = mapped.length ? mapped.map((m) => `clause ${m.ref}`).join(", ") : "";
  const placeholder = "[clause reference — confirm against your contract]";
  const basisText = basis || placeholder;
  const worst = snags.reduce((w, s) => (SEVERITIES.indexOf(s.severity) > SEVERITIES.indexOf(w) ? s.severity : w), "low");
  const days = REMEDY_DAYS[worst];
  const due = addWorkingDays(date, days);
  const anyVariation = snags.some((s) => s.variationSignals.length);
  const items = snags
    .map((s, i) => `${i + 1}. ${s.id} — ${s.title}${s.location ? ` (${s.location})` : ""}\n   ${s.description.replace(/\n+/g, " ")}\n   Severity: ${s.severity}${s.photos.length ? ` · Photos: ${s.photos.map((p) => p.filename).join(", ")}` : ""}`)
    .join("\n\n");

  const intro =
    docKind === "notification"
      ? `The following Defect(s) are notified under ${basisText} of the contract (${project.contractForm}). Please correct them within the period stated below or as the contract otherwise requires.`
      : `You are instructed, pursuant to ${basisText} of the contract (${project.contractForm}), to remedy the following defect(s):`;

  const text = `${TITLES[docKind](role)}

Project: ${project.name}
Contract: ${project.contractForm}
Reference: ${number}
Date: ${date}
From: ${role}

SUBJECT: ${snags.length === 1 ? `Remedy ${snags[0].title}` : `Remedy ${snags.length} defects`}

${intro}

${items}

Required action:
1. Investigate and identify the cause of each defect.
2. Propose the remedial method for review where the contract or the defect requires it.
3. Carry out the remedial works in accordance with the contract documents.
4. Provide evidence of completion and give access for inspection.

Timescale: complete within ${days} working day(s) of this ${docKind}, i.e. by ${due} (public holidays not accounted for).

Inspection: give at least 24 hours' notice before completion so the works can be inspected.

Contract basis: ${basisText}
${anyVariation ? "\nNote: one or more items show signs that they could be a change to the works rather than a defect (see register). If you consider any part of this constitutes a variation or change, notify in accordance with the contract before proceeding.\n" : "\nNote: if you consider any part of this constitutes a variation or change, notify in accordance with the contract before proceeding.\n"}
[DRAFT — requires review and approval by the ${role} before issue.]
`;
  return { text, kind: docKind, issuerRole: role, worstSeverity: worst, remedyDays: days, dueDate: due, mappedClauses: mapped, missingTopics: missing };
}

export function isOverdue(snag, today) {
  return snag.status === "instructed" && snag.dueDate && snag.dueDate < today;
}
