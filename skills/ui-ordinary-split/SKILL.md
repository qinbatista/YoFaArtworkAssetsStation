---
name: ui-ordinary-split
description: "Turn one retained UI image into a layered PSD at its original coordinates. Choose the material version before planning individual layers."
---

# Ordinary UI Split

1. Open the retained UI-marked original. Run `python -B bin/artwork_station.py inspect <material-id>`. Pass `--version` to select a retained revision.
2. Review the whole original and use the [plan format](../asset-atlas-split/SKILL.md) to record named, independently editable components. Put each part at its actual offset, preserving orientation, visible alpha and stacking order. Use optional local masks where layers require irregular boundaries.
3. Run `python -B bin/artwork_station.py split <material-id> --plan <file>` with the same library and revision. For a regular sprite sheet, use `--grid <columns> <rows>`.
4. Reopen the layered PSD and compare its canvas, editable pixel layers and positions. Inspect transparency and visible color at native size. Report any intentionally omitted regions or moved layers.

To select one member inside a UI atlas, use that atlas ID and bind the member in the plan, or use `--member <material-id>` with grid splitting. Review the remaining member coverage in the manifest.

## Shared source contract

Bind the single split to one exact original and version. Give independently reusable controls and states their own layers and keep each piece at its source offset.
