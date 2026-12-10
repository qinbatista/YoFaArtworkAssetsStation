# YoFaArtworkAssetsStation

A lightweight local artwork workspace adapted from the YoFaAssets material library. Save original files, build material and UI atlases, arrange cards on a canvas, and split artwork into reusable files.

## Start

Use Python 3.11 or newer. Run the commands from the project root.

**macOS and Linux**

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -B bin/artwork_station.py serve
```

**Windows PowerShell**

```powershell
py -3 -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
.venv\Scripts\python.exe -B bin\artwork_station.py serve
```

Open [the local material library](http://127.0.0.1:9011/ui). Use `serve --port 9012` if the default port is occupied. The service listens on the loopback interface. A direct link can include the selected folder and view.

## Manage artwork

- Import files with the picker, drag and drop, or clipboard paste. The library keeps original bytes and filenames, including files without a preview.
- Create folders from the sidebar. Open a card to rename it, move it to a folder, add a retained version, or mark a decodable image as UI.
- Select members from one folder and choose **组建图集**. A group of explicitly UI-marked images becomes a UI atlas. All other groups become material atlases. Each atlas keeps the selected versions and member order.
- Drag cards in **摆放画布** or use the move handle with arrow keys. To copy exact originals into a physical folder, use **放置文件** and choose a directory under `Library/placed/`.

The library lives in `Library/` by default. Run `bin/artwork_station.py --library <path> serve` with the same Python interpreter to use another directory. Originals, version metadata, canvas coordinates, and split output all stay on the local disk. Back up the library directory with the service stopped to capture its SQLite catalog and files together.

## Split an atlas

Open an atlas and choose **拆分图集**. Select the members and apply grids or draw source-pixel regions, then save. Material atlases yield transparent component PNGs and a manifest. UI atlases also yield one layered, original-size PSD per selected original. The result records omitted members and whether the visible composition matches the exact source.

The local Skills can drive the same workflow from the CLI. Copy the atlas ID from its detail view and issue the commands with the Python interpreter from Start.

```text
bin/artwork_station.py inspect <atlas-id>
bin/artwork_station.py split <atlas-id> --grid 2 2
bin/artwork_station.py split <atlas-id> --plan <reviewed-plan.json>
```

Use the [asset placement Skill](skills/assets-management/SKILL.md), [material atlas Skill](skills/asset-atlas-split/SKILL.md), or [UI collection Skill](skills/ui-collection-split/SKILL.md) for source bindings and plan examples. Flattened artwork with overlapping subjects requires reviewed boundaries or masks. Grid splitting works for artwork already arranged in cells.

## Align with YoFaAssets

The app checks the adjacent `YoFaAssets` checkout automatically, or reads the checkout selected by `YOFA_ASSETS_ROOT` or `--yofa-assets <checkout>`. Its allowlisted reader applies current material limits and compatible image formats and fingerprints the matching upstream Skills. It reads those files as data. When guidance changes, the header status and `align` output expose the changed documents for review.

The standalone bundle includes the same rules at the revision recorded in [yofa-contract.json](station/yofa-contract.json). Use `--standalone` to select those rules explicitly. Maintainers can refresh the bundle with `--yofa-assets <checkout> align --write-bundle` and verify the resulting rules.

## License

[MIT](LICENSE)
