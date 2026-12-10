"""Make exact-source PNG components and editable PSDs from reviewed bounds."""

import hashlib
from io import BytesIO
import json
import os
from pathlib import Path
import shutil
from uuid import uuid4

from .library import LibraryError, now, sha_file, title


def open_pixels(library, item, contract):
    from PIL import Image

    source = library.object_path(item["sha256"])
    if not source.is_file() or sha_file(source) != item["sha256"]:
        raise LibraryError("拆分源文件缺失或校验失败")
    if not item["width"] or item["width"] * item["height"] > contract["maxCanvasPixels"]:
        raise LibraryError("此素材没有可拆分的图片画布")
    if Path(item["filename"]).suffix.lower() in {".psd", ".psb"}:
        from psd_tools import PSDImage

        image = PSDImage.open(source).composite()
        if image is None:
            raise LibraryError("Photoshop 文件没有可读取的合成图")
        return image.convert("RGBA")
    with Image.open(source) as image:
        return image.convert("RGBA")


def grid_parts(width, height, columns, rows):
    if not (1 <= columns <= min(width, 32) and 1 <= rows <= min(height, 32)):
        raise LibraryError("网格尺寸超过图片像素范围")
    if columns * rows > 256:
        raise LibraryError("一次最多拆分 256 个区域")
    parts = []
    for row in range(rows):
        top, bottom = row * height // rows, (row + 1) * height // rows
        for column in range(columns):
            left, right = column * width // columns, (column + 1) * width // columns
            parts.append({
                "name": f"{row + 1:02d}-{column + 1:02d}",
                "bounds": [left, top, right - left, bottom - top],
            })
    return parts


def pixel_rect(value, width, height):
    if not isinstance(value, list) or len(value) != 4 or any(type(v) is not int for v in value):
        raise LibraryError("拆分区域须使用整数像素坐标")
    x, y, w, h = value
    if min(x, y) < 0 or min(w, h) <= 0 or x + w > width or y + h > height:
        raise LibraryError("拆分区域超出原图")
    return x, y, w, h


def reviewed_parts(specs, image, mask_root, disk, layer_limit):
    from PIL import Image, ImageChops

    if not isinstance(specs, list) or not 1 <= len(specs) <= 256:
        raise LibraryError("每张原图需要 1–256 个区域")
    names = set()
    pixels = 0
    for spec in specs:
        if not isinstance(spec, dict) or set(spec) - {"name", "bounds", "position", "mask"}:
            raise LibraryError("拆分方案格式无效")
        name = title(spec.get("name"))
        if name in names:
            raise LibraryError("同一原图内的图层名称须唯一")
        names.add(name)
        x, y, w, h = pixel_rect(spec.get("bounds"), image.width, image.height)
        pixels += w * h
        if pixels > layer_limit:
            raise LibraryError("图层像素总量超过当前规则上限")
        position = spec.get("position", [x, y])
        if not isinstance(position, list) or len(position) != 2:
            raise LibraryError("图层位置须为两个整数像素坐标")
        pixel_rect([*position, w, h], image.width, image.height)
        part = image.crop((x, y, x + w, y + h))
        if "mask" in spec:
            if mask_root is None or not isinstance(spec["mask"], str):
                raise LibraryError("请通过 Skill 命令使用本地遮罩")
            mask_path = (mask_root / spec["mask"]).resolve()
            if not mask_path.is_relative_to(mask_root):
                raise LibraryError("遮罩须位于方案文件同级目录内")
            with Image.open(mask_path, formats=["PNG"]) as opened:
                if opened.size not in {image.size, part.size}:
                    raise LibraryError("遮罩尺寸须与原图或裁剪区域匹配")
                mask = opened.convert("L")
                if mask.size == image.size:
                    mask = mask.crop((x, y, x + w, y + h))
            part.putalpha(ImageChops.multiply(part.getchannel("A"), mask))
        output = BytesIO()
        part.save(output, format="PNG")
        content = output.getvalue()
        sha256 = hashlib.sha256(content).hexdigest()
        filename = f"components/{sha256}.png"
        if not (disk / filename).exists():
            (disk / filename).write_bytes(content)
        yield part, {
            "name": name, "bounds": [x, y, w, h], "position": position,
            "sha256": sha256, "file": filename,
        }


def visible_match(reference, composite):
    from PIL import ImageChops

    # Premultiplication removes undefined RGB values under fully transparent pixels.
    return ImageChops.difference(reference.convert("RGBa"), composite.convert("RGBa")).getbbox(
        alpha_only=False
    ) is None


def render_member(library, source, spec, *, ui, contract, disk, mask_root):
    from PIL import Image

    image = open_pixels(library, source, contract)
    if image.size != (source["width"], source["height"]):
        raise LibraryError("原图画布尺寸已变化")
    spec_parts = spec.get("parts")
    if isinstance(spec.get("grid"), list) and len(spec["grid"]) == 2 and all(
        type(value) is int for value in spec["grid"]
    ):
        if spec_parts is not None:
            raise LibraryError("请为一张原图选择网格或自定义区域")
        spec_parts = grid_parts(image.width, image.height, *spec["grid"])
    layer_records = []
    composite = Image.new("RGBA", image.size)
    psd_path = None
    if ui:
        from psd_tools import PSDImage
        from psd_tools.api.layers import PixelLayer

        psd = PSDImage.new("RGBA", image.size)
        psd.background_color = None
        psd._merged_alpha = True
    for part, record in reviewed_parts(spec_parts, image, mask_root, disk, contract["maxLayerPixels"]):
        x, y = record["position"]
        composite.alpha_composite(part, (x, y))
        if ui:
            layer = PixelLayer.frompil(part, psd, top=y, left=x, name="Component")
            layer.name = record["name"]
        layer_records.append(record)
    if ui:
        psd_path = f"{source['id']}-{source['version']}.psd"
        psd.save(disk / psd_path)
    return {
        "id": source["id"], "version": source["version"], "filename": source["filename"],
        "sha256": source["sha256"], "canvas": list(image.size), "layers": layer_records,
        "matchesSource": visible_match(image, composite),
        "psd": psd_path, "psdSha256": sha_file(disk / psd_path) if psd_path else None,
    }


def split_scope(library, scope, plan, contract, *, version=None, mask_root=None):
    """Bind an ordered plan to current members and publish one result directory."""
    source = library.source_scope(scope, version)
    if not isinstance(plan, dict) or set(plan) != {"members"} or not isinstance(plan["members"], list):
        raise LibraryError("拆分方案需要 members 列表")
    selected = {}
    for member in plan["members"]:
        if not isinstance(member, dict) or not isinstance(member.get("id"), str) or member["id"] in selected:
            raise LibraryError("拆分成员缺少编号或重复")
        selected[member["id"]] = member
    sources = {item["id"]: item for item in source["members"]}
    if not selected or not selected.keys() <= sources.keys():
        raise LibraryError("方案成员不属于此素材或图集")
    for member_id, spec in selected.items():
        item = sources[member_id]
        if spec.get("version") != item["version"] or spec.get("sha256") != item["sha256"]:
            raise LibraryError("拆分方案的原图版本或 SHA 已变化")

    split_id = uuid4().hex
    stage = library.incoming / split_id
    destination = library.split_root / split_id
    stage.mkdir()
    (stage / "components").mkdir()
    try:
        rendered = [
            render_member(
                library, item, selected[member_id], ui=source["kind"] == "ui",
                contract=contract, disk=stage, mask_root=mask_root,
            )
            for member_id, item in sources.items() if member_id in selected
        ]
        manifest = {
            "format": 1, "id": split_id, "scope": scope, "kind": source["kind"],
            "created": now(), "members": rendered,
            "pending": [
                {"id": item["id"], "version": item["version"], "filename": item["filename"]}
                for member_id, item in sources.items() if member_id not in selected
            ],
        }
        (stage / "manifest.json").write_text(
            json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8",
        )
        try:
            with library.connect(write=True) as database:
                os.replace(stage, destination)
                database.execute("INSERT INTO splits VALUES (?, ?, ?)", (split_id, scope, manifest["created"]))
        except BaseException:
            if destination.is_dir():
                shutil.rmtree(destination)
            raise
        return manifest
    finally:
        if stage.is_dir():
            shutil.rmtree(stage)
