---
name: ui-collection-split
description: "Export a local UI atlas to one editable PSD per member. Track each source version and preserve every placement of shared artwork, even for identical originals."
---

# Collection UI Split

1. Copy the atlas ID from its detail. Run `python -B bin/artwork_station.py inspect <atlas-id>`. Bind each member's exact version and SHA, including separate members with identical bytes. Preserve member order.
2. Review every selected original. Record functional groups, independent controls, shared sprites and their own positions in the [split plan](../asset-atlas-split/SKILL.md). Matching native PNG bytes are stored once per split. Each receiving PSD retains its independent placement. Keep different variants as separate layers.
3. Use the station's **拆分图集** editor or run `python -B bin/artwork_station.py split <atlas-id> --plan <file>`. The browser and CLI write to the same library. Use `--grid <columns> <rows>` for regular sheets, with repeatable `--member` when only selected originals should be split.
4. Open the manifest and each PSD. Compare canvas dimensions, names, transparency, stacking order and positions against each bound original. Check a shared component at every receiving position. Report selected members, omitted members and each visual comparison outcome.

## Shared source contract

Keep the selected member order and version bindings. Record each original’s independent canvas and layer offsets even when members reuse the same extracted component.
