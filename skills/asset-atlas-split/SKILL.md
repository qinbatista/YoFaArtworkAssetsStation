---
name: asset-atlas-split
description: "Extract reusable component PNGs and record sheet coverage for a local material atlas. Use UI Split when the deliverable is an editable interface PSD."
---

# Asset Atlas Split

1. Select the exact material or atlas ID. Run `python -B bin/artwork_station.py inspect <id>`. Check each chosen member's version, SHA, actual original, canvas and classification. Keep mixed-format members in the atlas and report any that await splitting.
2. Review the original image at full size. For a regular sheet, use `python -B bin/artwork_station.py split <id> --grid <columns> <rows>`. For selected members, pass their exact IDs with repeatable `--member`. Use a reviewed plan for irregular regions, transparent edge masks or explicit layer positions.
3. Run the plan against the same library and inspect the delivered manifest. It binds every component to the original version and SHA, source bounds, canvas and placement. Reopen every exported PNG, verify its alpha and compare its visible pixels to the approved source area. Confirm pending coverage separately from the exported parts.

A plan uses members in atlas order. Replace the illustrative IDs and SHA with those returned by inspection.

```json
{
  "members": [{
    "id": "<material-id>",
    "version": "<retained-version>",
    "sha256": "<original-sha256>",
    "parts": [
      {"name": "01_handle", "bounds": [16, 12, 80, 48]},
      {"name": "02_plate", "bounds": [100, 12, 128, 80], "mask": "plate-mask.png"}
    ]
  }]
}
```

Use `split <id> --plan <file>`. Bounds are `[left, top, width, height]` in original pixels. Draw optional grayscale PNG masks at the crop size or original canvas size. Store them with the plan and preserve partially transparent edges. Layer order is back to front. Optional `position` sets a top-left output offset. The browser's split editor accepts grid and rectangle plans.

Keep reviewed layers and their files with the split that owns them. Verify the original SHA stays the same. See [UI Split](../ui-split/SKILL.md) for an editable Photoshop handoff.
