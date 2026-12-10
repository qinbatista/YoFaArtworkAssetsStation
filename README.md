# YoFaArtworkAssetsStation

A lightweight local edition of the YoFaAssets material collection. The homepage opens directly at the original-style folder grid. Save original files, arrange them on the canvas, preview versions, and split material and UI atlases.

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

Open [the local material library](http://127.0.0.1:9011/ui). Use `serve --port 9012` if the default port is occupied. The service listens on the loopback interface. Use a folder's URL to reopen it directly.

## Manage artwork

- Right-click the collection background and choose **新建文件夹**. Right-click a folder card to rename it or use **删除文件夹**. Choose **撤销** to restore the folder and its contents.
- Open a folder to import into its canvas. Choose **导入素材** from the canvas menu, drag and drop, or paste from the clipboard. The library keeps original bytes and filenames, including files without a preview.
- Click a card to view the original and its versions. Right-click for **素材属性 / 添加版本** to rename, move, or add a retained version. Use **标记为 UI 图集** on a UI source image.
- Drag one card onto another to group them. For a larger group, Ctrl-click or Command-click cards in the same folder and use **归类所选素材**. A group of explicitly UI-marked images becomes a UI atlas. All other groups become material atlases. Each atlas keeps the selected versions and member order.
- Drag a card to an empty part of the canvas or use the arrow keys while the card is focused. Drag the background to pan and scroll to zoom. To copy exact originals into a physical folder, choose **放置文件** and enter a path under `Library/placed/`.

The library lives in `Library/` by default. Run `bin/artwork_station.py --library <path> serve` with the same Python interpreter to use another directory. Originals, version metadata, canvas coordinates, and split output all stay on the local disk. Back up the library directory with the service stopped to capture its SQLite catalog and files together.

To recover a folder from an earlier deletion, run `bin/artwork_station.py trash` with the launch interpreter to find its ID, then run `bin/artwork_station.py trash --restore <folder-id>` with the same library selection.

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

YoFaAssets is the upstream owner of the shared presentation and portable Skills. Its foreground `git-sync` publishes changes to this repository. The [mirror manifest](mirror.json) records all synchronized paths. A clean sibling checkout on the publishing computer updates automatically. A separate installation receives the same HTML, JavaScript, styles and Skills with its normal Git update.

The app checks the adjacent `YoFaAssets` checkout automatically, or reads the checkout selected by `YOFA_ASSETS_ROOT` or `--yofa-assets <checkout>`. It reads the matching upstream stylesheets on each page load and applies current material limits and compatible image formats. **同步** and `align` report when linked guidance differs from the installed bundle.

An independent installation uses the bundled [stylesheets](website/yofa/source.json), [rules](station/yofa-contract.json) and local Skills. Use `--standalone` to select the offline bundle explicitly. File operations continue to use the local library in either mode.

## License

[MIT](LICENSE)
