---
name: ui-split
description: "Select a local Photoshop workflow by the source selection. Route one retained UI original to Ordinary and a group with reused components to Collection."
---

# UI Split

This Skill adapts the YoFaAssets UI split dispatcher to retained local originals. Select the exact source and use [Ordinary UI Split](../ui-ordinary-split/SKILL.md) for one image, or [Collection UI Split](../ui-collection-split/SKILL.md) for an atlas.

Before splitting, inspect the complete source, its actual canvas and alpha. Give independently reusable or stateful artwork its own layer. Keep fixed ornament with its control. Record runtime labels outside the component plan. For overlapping or irregular artwork, review local masks at native size and report exposed areas that would need new artwork.

Use the [reviewed plan format](../asset-atlas-split/SKILL.md) with the selected UI version. Each selected member gets PNG components, exact positioning data and a layered PSD. Reopen the PSD to confirm its canvas, layer names, alpha, order and offsets. Review its stored composite against the original when the plan covers the complete visible image. Each local split creates a separate result directory and leaves prior results available.

## Shared source contract

Keep the source canvas dimensions and position every extracted layer in source pixels. Reopen the layered result and check transparency, offsets, order, and visible coverage against the retained original.
