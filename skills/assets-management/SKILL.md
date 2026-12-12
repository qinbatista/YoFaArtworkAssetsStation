---
name: assets-management
description: "Import, classify, version or place local materials in the standalone station. Identify the retained original by material ID and revision before selecting a split."
---

# Assets Management

This is the local-workspace adaptation of YoFaAssets `skills/assets-management`. Use the exact folder, material ID, selected version and SHA throughout. The station database owns membership and current pointers. Local originals remain immutable.

1. Open the destination folder directly from the material collection or create one from the folder-area menu. Import files on the folder canvas. Verify each original name and reopened version. Any file can be saved as an original. A preview requires a supported, decodable image.
2. Move or rename the material through **素材属性 / 添加版本** in the card menu. Use **标记为 UI 图集** when a decodable image represents a UI original. Drag a card over another card or use **归类所选素材** to group selected versions. A group of individually UI-marked images becomes a UI atlas. Mixed content uses the material atlas classification.
3. For canvas placement, move cards in the folder canvas and read back their coordinates after reopening. For file placement, use **放置文件**, or `python -B bin/artwork_station.py place <id> --folder <relative-directory>`. Use `--version` for a retained material version. Read the returned path and compare its SHA with the inspected original. The library chooses a separate name when a different file already occupies a destination.
4. Use `python -B bin/artwork_station.py inspect <id>` to bind an exact source before a split. Route material atlases to [Asset Atlas Split](../asset-atlas-split/SKILL.md) and UI to [UI Split](../ui-split/SKILL.md).

Use the interpreter and library selection that started the website. Follow the [launch instructions](../../README.md#start) for host-specific commands.

**删除文件夹** hides a folder and its descendants in the local catalog while retaining their IDs and contents. Use **撤销** immediately or use the [local recovery command](../../README.md#manage-artwork) for an earlier deletion.

## Source alignment

Run `python -B bin/artwork_station.py align`. When `changedGuidance` lists a path, open that file in the resolved YoFaAssets checkout and check its scope before applying the local workflow. Use the adjacent `YoFaAssets` checkout or the one explicitly configured by the operator. The station uses its bundled contract independently when that checkout is unavailable.

## Shared source contract

Bind every placement to the exact original bytes, selected version, and destination. Reopen the placed file and verify its identity against the selected version.
