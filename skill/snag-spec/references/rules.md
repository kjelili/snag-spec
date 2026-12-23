# Snag-to-Spec rules

## Defect types (keyword classification)

| Key | Type | Category | Default severity | Keywords |
|---|---|---|---|---|
| fire-stopping | Fire stopping non-compliance | compliance | critical | fire stopping, fire seal, fire stop, compartmentation, penetration, intumescent |
| fire-doors | Compartmentation/doors/fire rating non-compliance | compliance | critical | fire door, fire rating, compartment, fd30, fd60, door closer, smoke seal |
| water-ingress | Waterproofing/water ingress | quality | high | water ingress, leak, leaking, damp, waterproofing, moisture, water damage, membrane |
| structural | Structural cracking/movement | safety | high | structural, crack, cracking, movement, settlement, deflection, subsidence |
| mep-failure | MEP functional failure | quality | high | mep, mechanical, electrical, plumbing, not working, failure, no power, no heating, tripping, ventilation |
| spec-nonconformance | Spec/drawing non-conformance | quality | med | not to spec, not per drawing, not as drawn, wrong, incorrect, non-conforming, different from specification |
| workmanship | Workmanship finish defects | quality | med | finish, finishing, cosmetic, appearance, uneven, scuff, paint, gap, misaligned, poor quality |
| incomplete | Incomplete works | incomplete | med | incomplete, missing, not finished, outstanding, not installed, not fitted |
| damage | Damage to completed work | damage | med | damaged, damage, scratched, dent, dented, broken, chipped, cracked tile |
| access-maintenance | Access/maintenance non-compliance | compliance | med | access panel, maintenance, clearance, no access, cannot access, inaccessible |

Keywords match whole words; multi-word phrases score double. Confidence below 0.6 is reported as uncertain. No match → "unclassified" (quality category, med severity).

## Category → contract topics

| Category | Topics |
|---|---|
| compliance | statutory_compliance, quality, inspection_testing, defective_work |
| safety | statutory_compliance, quality, defective_work |
| quality | workmanship, materials, quality, defective_work |
| incomplete | completion, practical_completion_support |
| damage | protection_of_works, make_good_damage |

## Topics (map each to a clause in your own contract)

| Topic | Meaning |
|---|---|
| defective_work | Work not in accordance with the contract / defective work |
| workmanship | Standards of workmanship |
| materials | Quality and standards of materials and goods |
| quality | Quality requirements generally |
| statutory_compliance | Compliance with statutory requirements |
| inspection_testing | Inspection, opening up and testing |
| completion | Completion obligations |
| practical_completion_support | Practical completion / completion certificate conditions |
| protection_of_works | Protection of the works |
| make_good_damage | Making good damage |
| rectification_period | Rectification / defects period |
| schedule_of_defects | Schedule of defects |
| making_good | Making good defects |
| instructions | Power to issue instructions |
| removal_replacement | Removal of non-compliant work, materials or goods |
| variation_risk | Variations / changes and notification |

## Remedy periods

Working days from the issue date, by the worst severity in the document: low 14, med 7, high 3, critical 1. Weekends are skipped; public holidays are not.

## Status flow

open → instructed (set by `doc issue`) → rectified → verified → closed. `disputed` can be set at any time. Closing requires verified; verified requires rectified.

## Variation signals

Wording such as "not shown on drawings", "design clash", "client asked", "additional work", "discrepancy", "as instructed", "existing" or "by others" flags a snag for a decision before instructing.
