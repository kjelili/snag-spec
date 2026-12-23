---
name: snag-spec
description: Construction defect (snag) register and contract instruction drafting. Records snags with location, photos and severity; classifies the defect type; maps it to contract topics (defective work, making good, statutory compliance, completion…) using the clause references the project team supplies for their own contract; flags items that may be variations rather than defects; drafts numbered Architect's/Contract Administrator's instructions or NEC-style defect notifications with remedy dates; tracks status to verified close-out and produces a schedule of defects. Local-first, no network. Use when the user mentions snags, snagging lists, defects, punch lists, schedules of defects, architect's instructions, or remedying defective work under JCT, NEC, FIDIC or similar.
---

# Snag-to-Spec

One CLI, one local JSON file, no network calls.

```
node <skill-dir>/scripts/snagspec.mjs <command> [options]
```

Needs Node.js 18.17+. `--help` lists everything; `--json` for parsing. Data lives in
`./.snagspec/register.json` (or `--store PATH` / `SNAGSPEC_STORE`). Tell the user where on first use.

## Contract references: never from memory

This skill contains **no contract clause text and no clause numbers**. Clause numbering differs
between publishers, editions and amended contracts, and a wrong reference in a formal instruction
causes real disputes.

- Ask the user which contract and edition they are on, and for the clause numbers they use for the
  topics in `topics` (at least `defective_work`; usually also `making_good`, `instructions`,
  `statutory_compliance`, `removal_replacement`). Record them with `clauses set <topic> <ref>`.
- Do not supply clause numbers from your own knowledge, even if asked to "just use the usual ones".
  You may explain what a topic covers. If the user wants you to suggest numbers anyway, say clearly
  that they must check each against their executed contract, and still leave it to them to enter.
- Do not quote contract wording. Paraphrase obligations in plain English if needed.

## Workflow

1. **Project:** `project init --name "..." --form "JCT DB 2016"` (or "NEC4 ECC", "FIDIC Red 2017"…).
   JCT and others default to instructions from the Architect/Contract Administrator; NEC defaults to
   defect notifications from the Supervisor. Override with `--issuer-role` / `--kind`.
2. **Clause map** (see above): `topics`, then `clauses set defective_work <ref>` etc.
3. **Raise snags** from walk-round notes, photos or a pasted list — one snag per defect:
   ```bash
   node scripts/snagspec.mjs snag add --title "Water ingress at L2 window" \
     --description "Damp patch below window head in flat 2.04; membrane lap appears open" \
     --location "Flat 2.04" --photo IMG_0412.jpg
   ```
   Write descriptions that are factual and specific (what, where, extent, how observed). Do not
   assert cause or blame unless the user stated it. The CLI classifies type and severity; if it
   reports low confidence or you disagree, set `--type` / `--severity` with `snag update`.
   Use `classify --text` to preview.
4. **Decide variation risk.** Snags flagged "possible variation / other responsibility" (not on
   drawings, client request, design clash, by others…) should be raised with the user before
   instructing — instructing a change as a defect can concede a variation or cause a dispute.
5. **Draft:** `draft SN-001 [SN-002 …] --out AI-001.md`. Improve the wording if needed (clear,
   neutral, specific), then `doc revise AI-001 --text @AI-001.md`. Drafts never claim to be issued.
6. **Issue — only on the user's say-so.** `doc issue AI-001 --confirm` records that the user has
   actually issued it and starts the remedy clock (working days by severity: critical 1, high 3,
   med 7, low 14; public holidays not counted — tell the user to check). Never run this unprompted.
7. **Track:** `snag update SN-001 --status rectified --note "..."` → `verified` (after inspection)
   → `closed`. Closing requires verification first. `overdue` lists late items.
8. **Report:** `register --out schedule-of-defects.md` (`--all` includes closed items).

## Boundaries

This is drafting and record-keeping support for a competent contract administrator. It does not
give legal advice or decide whether something is a defect or a variation — say so if asked, and
suggest the user takes advice on disputed items. Rules: `references/rules.md`.
