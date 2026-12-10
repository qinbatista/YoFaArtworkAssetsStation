"""Read the small, declarative part of the YoFaAssets material contract."""

import ast
import hashlib
import json
import os
from pathlib import Path


PROJECT = Path(__file__).resolve().parents[1]
BUNDLE = PROJECT / "station" / "yofa-contract.json"
RULE_SOURCES = (
    "AGENTS.md",
    "skills/assets-management/SKILL.md",
    "skills/assets-management/references/folder-ui-classification.md",
    "skills/ui-split/SKILL.md",
    "skills/ui-ordinary-split/SKILL.md",
    "skills/ui-collection-split/SKILL.md",
    "skills/ui-split/references/png-to-layered-psd.md",
)
POLICY_SOURCES = (
    "scripts/ui_atlases.py",
    "scripts/ui_image_marks.py",
    "scripts/ui_psd_export.py",
)


def literal(tree, name):
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(
            isinstance(target, ast.Name) and target.id == name for target in node.targets
        ):
            return ast.literal_eval(node.value)
    raise ValueError(f"Missing upstream constant: {name}")


def atlas_member_limit(tree):
    # YoFaAssets owns the limit in the actual atlas validator.
    for node in tree.body:
        if not isinstance(node, ast.FunctionDef) or node.name != "validate_atlas":
            continue
        for condition in ast.walk(node):
            if (
                isinstance(condition, ast.Compare)
                and len(condition.ops) == 2
                and all(isinstance(operator, ast.LtE) for operator in condition.ops)
                and ast.unparse(condition.left) == "1"
                and ast.unparse(condition.comparators[0]) == "len(members)"
            ):
                return ast.literal_eval(condition.comparators[-1])
    raise ValueError("Missing upstream atlas member limit")


def read_upstream(root):
    root = Path(root).resolve()
    if not (root / "bin/yofa_assets.py").is_file():
        raise FileNotFoundError(root / "bin/yofa_assets.py")
    sources = {}
    for name in RULE_SOURCES + POLICY_SOURCES:
        source = (root / name).resolve(strict=True)
        if not source.is_relative_to(root):
            raise ValueError(f"Source escapes the YoFaAssets checkout: {name}")
        sources[name] = source.read_bytes()
    return contract_from_sources(sources)


def contract_from_sources(sources):
    atlas, marks, psd = (ast.parse(sources[name], filename=name) for name in POLICY_SOURCES)
    contract = {
        "format": 1,
        "resourceCollectionSchema": literal(atlas, "RESOURCE_COLLECTION_SCHEMA"),
        "uiAtlasSchema": literal(atlas, "UI_ATLAS_SCHEMA"),
        "uiMarkSchema": literal(marks, "UI_IMAGE_MARK_SCHEMA"),
        "atlasMemberLimit": atlas_member_limit(atlas),
        "rasterSuffixes": sorted(literal(psd, "IMAGE_SUFFIXES")),
        "maxCanvasPixels": literal(psd, "MAX_PIXELS"),
        "maxLayerPixels": literal(psd, "MAX_LAYER_PIXELS"),
        "sourceFiles": {
            name: hashlib.sha256(content).hexdigest() for name, content in sources.items()
        },
    }
    for key, maximum in (
        ("atlasMemberLimit", 4096), ("maxCanvasPixels", 96_000_000),
        ("maxLayerPixels", 192_000_000),
    ):
        if type(contract[key]) is not int or not 1 <= contract[key] <= maximum:
            raise ValueError(f"Unsupported upstream {key}")
    if not contract["rasterSuffixes"] or any(
        not isinstance(value, str) or not value.startswith(".")
        for value in contract["rasterSuffixes"]
    ):
        raise ValueError("Invalid upstream raster extension list")
    return contract


class Alignment:
    def __init__(self, source=None, *, standalone=False):
        self.bundled = json.loads(BUNDLE.read_text(encoding="utf-8"))
        configured = source or os.environ.get("YOFA_ASSETS_ROOT")
        adjacent = PROJECT.parent / "YoFaAssets"
        self.source = None
        if not standalone:
            self.source = Path(configured).expanduser() if configured else (
                adjacent if adjacent.is_dir() else None
            )

    def current(self):
        if self.source is None:
            return {"status": "bundled", **self.bundled}
        try:
            current = read_upstream(self.source)
        except (OSError, ValueError, TypeError, SyntaxError) as error:
            return {"status": "bundled", "sourceError": str(error), **self.bundled}
        changed = [
            path for path in RULE_SOURCES
            if current["sourceFiles"][path] != self.bundled["sourceFiles"].get(path)
        ]
        return {"status": "aligned", "changedGuidance": changed, **current}
