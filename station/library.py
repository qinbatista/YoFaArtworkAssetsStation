"""One local catalog for folders, originals, atlases, and placement."""

from contextlib import closing, contextmanager
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
from uuid import uuid4


class LibraryError(ValueError):
    pass


ROOT_FOLDER = "root"
CHUNK = 1024 * 1024
ID_PATTERN = re.compile(r"[a-f0-9]{32}")
WINDOWS_DEVICES = {"CON", "PRN", "AUX", "NUL"} | {
    f"{prefix}{number}" for prefix in ("COM", "LPT") for number in range(1, 10)
}

SCHEMA = """
CREATE TABLE IF NOT EXISTS folders (
    id TEXT PRIMARY KEY, name TEXT NOT NULL,
    parent TEXT REFERENCES folders(id),
    UNIQUE(parent, name COLLATE NOCASE)
);
INSERT OR IGNORE INTO folders VALUES ('root', '', NULL);
CREATE TABLE IF NOT EXISTS folder_trash (
    folder TEXT PRIMARY KEY REFERENCES folders(id),
    parent TEXT NOT NULL REFERENCES folders(id),
    deleted TEXT NOT NULL
);
CREATE VIEW IF NOT EXISTS active_folders AS
    WITH RECURSIVE tree(id, name, parent) AS (
        SELECT id, name, parent FROM folders WHERE id = 'root'
        UNION ALL
        SELECT f.id, f.name, f.parent FROM folders f JOIN tree t ON f.parent = t.id
    )
    SELECT id, name, parent FROM tree;
CREATE TABLE IF NOT EXISTS materials (
    id TEXT PRIMARY KEY, name TEXT NOT NULL,
    folder TEXT NOT NULL REFERENCES folders(id), ui INTEGER NOT NULL DEFAULT 0,
    x INTEGER, y INTEGER,
    current TEXT NOT NULL REFERENCES versions(id) DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE IF NOT EXISTS versions (
    id TEXT PRIMARY KEY, material TEXT NOT NULL REFERENCES materials(id),
    filename TEXT NOT NULL, sha256 TEXT NOT NULL, size INTEGER NOT NULL,
    width INTEGER, height INTEGER, created TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS versions_by_material ON versions(material);
CREATE TABLE IF NOT EXISTS atlases (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, folder TEXT NOT NULL REFERENCES folders(id),
    kind TEXT NOT NULL CHECK(kind IN ('resource', 'ui'))
);
CREATE TABLE IF NOT EXISTS members (
    atlas TEXT NOT NULL REFERENCES atlases(id) ON DELETE CASCADE,
    ordinal INTEGER NOT NULL, version TEXT NOT NULL REFERENCES versions(id),
    PRIMARY KEY(atlas, ordinal), UNIQUE(atlas, version)
);
CREATE TABLE IF NOT EXISTS splits (
    id TEXT PRIMARY KEY, scope TEXT NOT NULL, created TEXT NOT NULL
);
"""


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def identifier(value):
    if not isinstance(value, str) or not ID_PATTERN.fullmatch(value):
        raise LibraryError("素材编号无效")
    return value


def title(value):
    if not isinstance(value, str) or not value.strip() or len(value.strip()) > 180:
        raise LibraryError("名称须为 1–180 个字符")
    if any(ord(char) < 32 for char in value):
        raise LibraryError("名称包含无效字符")
    return value.strip()


def original_filename(value):
    if (
        not isinstance(value, str) or value in {"", ".", ".."}
        or len(value) > 255 or any(char in value for char in "/\\\0")
    ):
        raise LibraryError("原文件名无效")
    return value


def portable_leaf(value):
    clean = re.sub(r'[<>:"/\\|?*\x00-\x1f\x7f]', "_", value).strip(" .")
    if not clean:
        return "material"
    if clean.split(".")[0].upper() in WINDOWS_DEVICES:
        clean = "_" + clean
    while len(clean.encode("utf-8")) > 220:
        clean = clean[:-1].rstrip(" .")
    return clean


def sha_file(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def image_size(path, filename, contract):
    suffix = Path(filename).suffix.lower()
    if suffix not in {*contract["rasterSuffixes"], ".psd", ".psb"}:
        return None, None
    from PIL import Image

    try:
        with Image.open(path) as image:
            width, height = image.size
            if width * height <= contract["maxCanvasPixels"]:
                image.verify()
                return width, height
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError):
        pass
    return None, None


class Library:
    def __init__(self, root):
        self.root = Path(root).expanduser().resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        self.objects = self.root / "originals"
        self.incoming = self.root / ".incoming"
        self.split_root = self.root / "splits"
        self.placed = self.root / "placed"
        self.database = self.root / "catalog.sqlite3"
        for directory in (self.objects, self.incoming, self.split_root, self.placed):
            if directory.is_symlink():
                raise LibraryError(f"本地素材库目录不能是链接: {directory.name}")
            directory.mkdir(exist_ok=True)
        with closing(sqlite3.connect(self.database, timeout=10)) as database:
            database.execute("PRAGMA journal_mode = WAL")
            database.execute("PRAGMA foreign_keys = ON")
            database.executescript(SCHEMA)

    @contextmanager
    def connect(self, *, write=False):
        with closing(sqlite3.connect(self.database, timeout=10, isolation_level=None)) as database:
            database.row_factory = sqlite3.Row
            database.execute("PRAGMA foreign_keys = ON")
            database.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            try:
                yield database
                if database.in_transaction:
                    database.commit()
            except BaseException:
                if database.in_transaction:
                    database.rollback()
                raise

    def object_path(self, sha256):
        return self.objects / sha256[:2] / sha256

    @staticmethod
    def folder(database, folder):
        entry = database.execute("SELECT * FROM active_folders WHERE id = ?", (folder,)).fetchone()
        if entry is None:
            raise LibraryError("找不到素材文件夹")
        return entry

    def create_folder(self, name, parent):
        folder_id = uuid4().hex
        with self.connect(write=True) as database:
            self.folder(database, parent)
            database.execute("INSERT INTO folders VALUES (?, ?, ?)", (folder_id, title(name), parent))
        return folder_id

    def rename_folder(self, folder_id, name):
        if folder_id == ROOT_FOLDER:
            raise LibraryError("不能重命名素材库根目录")
        with self.connect(write=True) as database:
            self.folder(database, folder_id)
            database.execute("UPDATE folders SET name = ? WHERE id = ?", (title(name), folder_id))

    def trash_folder(self, folder_id):
        if folder_id == ROOT_FOLDER:
            raise LibraryError("不能删除素材库根目录")
        with self.connect(write=True) as database:
            if database.execute("SELECT 1 FROM folder_trash WHERE folder = ?", (folder_id,)).fetchone():
                return
            folder = self.folder(database, folder_id)
            database.execute("INSERT INTO folder_trash VALUES (?, ?, ?)", (folder_id, folder["parent"], now()))
            database.execute("UPDATE folders SET parent = NULL WHERE id = ?", (folder_id,))

    def trashed_folders(self):
        with self.connect() as database:
            return [dict(row) for row in database.execute(
                """SELECT f.id, f.name, t.parent, t.deleted
                   FROM folder_trash t JOIN folders f ON f.id = t.folder
                   ORDER BY t.deleted DESC, t.rowid DESC"""
            )]

    def restore_folder(self, folder_id):
        with self.connect(write=True) as database:
            folder = database.execute(
                """SELECT f.name, coalesce(p.id, ?) AS parent
                   FROM folder_trash t JOIN folders f ON f.id = t.folder
                   LEFT JOIN active_folders p ON p.id = t.parent
                   WHERE f.id = ?""",
                (ROOT_FOLDER, folder_id),
            ).fetchone()
            if folder is None:
                return dict(self.folder(database, folder_id))
            parent = folder["parent"]
            name = folder["name"]
            number = 2
            while database.execute(
                "SELECT 1 FROM folders WHERE parent = ? AND name COLLATE NOCASE = ?",
                (parent, name),
            ).fetchone():
                suffix = f" ({number})"
                name = folder["name"][:180 - len(suffix)] + suffix
                number += 1
            database.execute("UPDATE folders SET parent = ?, name = ? WHERE id = ?", (parent, name, folder_id))
            database.execute("DELETE FROM folder_trash WHERE folder = ?", (folder_id,))
            return {"id": folder_id, "name": name, "parent": parent}

    @staticmethod
    def version(database, material_id, version_id=None):
        row = database.execute(
            """SELECT m.id, m.name, m.folder, m.ui, m.x, m.y, m.current,
                      v.id AS version, v.filename, v.sha256, v.size, v.width, v.height, v.created,
                      (SELECT count(*) FROM versions w WHERE w.material = m.id AND w.rowid <= v.rowid) AS versionNumber,
                      (SELECT count(*) FROM versions w WHERE w.material = m.id) AS versionCount
               FROM materials AS m JOIN versions AS v ON v.material = m.id
               WHERE m.id = ? AND v.id = coalesce(?, m.current)""",
            (material_id, version_id),
        ).fetchone()
        if row is None:
            raise LibraryError("找不到指定的素材版本")
        return dict(row)

    def material(self, material_id, version_id=None):
        with self.connect() as database:
            result = self.version(database, material_id, version_id)
            result["versions"] = [
                dict(row) for row in database.execute(
                    "SELECT id, filename, sha256, created FROM versions WHERE material = ? ORDER BY rowid DESC",
                    (material_id,),
                )
            ]
        return result

    def catalog(self):
        with self.connect() as database:
            folders = [dict(row) for row in database.execute("SELECT * FROM active_folders ORDER BY name")]
            materials = [
                self.version(database, row["id"])
                for row in database.execute(
                    "SELECT m.id FROM materials m JOIN active_folders f ON f.id = m.folder ORDER BY m.rowid DESC"
                )
            ]
            atlases = [
                {**dict(row), "members": self.atlas_members(database, row["id"])}
                for row in database.execute(
                    "SELECT a.* FROM atlases a JOIN active_folders f ON f.id = a.folder ORDER BY a.rowid DESC"
                )
            ]
        return {"folders": folders, "materials": materials, "atlases": atlases}

    def save_original(self, stream, length, *, filename, folder, upload_id, contract,
                      material_id=None, expected=None):
        """Stream exact bytes, then commit the version and its current pointer."""
        filename = original_filename(filename)
        identifier(upload_id)
        if type(length) is not int or length < 0:
            raise LibraryError("缺少有效的文件长度")
        stage = self.incoming / uuid4().hex
        digest = hashlib.sha256()
        try:
            with stage.open("xb") as target:
                remaining = length
                while remaining:
                    data = stream.read(min(remaining, CHUNK))
                    if not data:
                        raise LibraryError("上传中断，文件未保存")
                    target.write(data)
                    digest.update(data)
                    remaining -= len(data)
            sha256 = digest.hexdigest()
            width, height = image_size(stage, filename, contract)
            with self.connect(write=True) as database:
                prior = database.execute("SELECT * FROM versions WHERE id = ?", (upload_id,)).fetchone()
                if prior:
                    same_upload = (
                        prior["material"] == (material_id or upload_id)
                        and prior["filename"] == filename and prior["sha256"] == sha256
                    )
                    if not same_upload:
                        raise LibraryError("上传编号已绑定到其他文件")
                    return self.version(database, prior["material"], upload_id)
                if material_id is None:
                    material_id = upload_id
                    self.folder(database, folder)
                    database.execute(
                        "INSERT INTO materials(id, name, folder, current) VALUES (?, ?, ?, ?)",
                        (material_id, filename, folder, upload_id),
                    )
                else:
                    current = self.version(database, material_id)
                    self.folder(database, current["folder"])
                    if current["version"] != expected:
                        raise LibraryError("素材版本已变化，请刷新后再添加版本")
                    if current["ui"] and width is None:
                        raise LibraryError("已标记为 UI 的素材需要图片版本")
                object_path = self.object_path(sha256)
                object_path.parent.mkdir(exist_ok=True)
                if not object_path.exists():
                    os.replace(stage, object_path)
                elif not object_path.is_file() or sha_file(object_path) != sha256:
                    raise LibraryError("本地原文件校验失败")
                database.execute(
                    "INSERT INTO versions VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    (upload_id, material_id, filename, sha256, length, width, height, now()),
                )
                database.execute("UPDATE materials SET current = ? WHERE id = ?", (upload_id, material_id))
                return self.version(database, material_id)
        finally:
            stage.unlink(missing_ok=True)

    def update_material(self, material_id, *, folder=None, name=None, ui=None, position=None):
        with self.connect(write=True) as database:
            current = self.version(database, material_id)
            self.folder(database, current["folder"])
            if folder is not None:
                self.folder(database, folder)
            if ui is not None and type(ui) is not bool:
                raise LibraryError("UI 标记无效")
            if ui is True and current["width"] is None:
                raise LibraryError("仅可标记可解码的图片")
            if ui is False and database.execute(
                """SELECT 1 FROM atlases a JOIN members mb ON a.id = mb.atlas
                   JOIN versions v ON v.id = mb.version WHERE a.kind = 'ui' AND v.material = ?""",
                (material_id,),
            ).fetchone():
                raise LibraryError("请先解散包含此素材的 UI 图集")
            x, y = current["x"], current["y"]
            if position is not None:
                if (
                    not isinstance(position, list) or len(position) != 2
                    or any(type(value) is not int or not 0 <= value <= 20000 for value in position)
                ):
                    raise LibraryError("画布位置无效")
                x, y = position
            elif folder is not None and folder != current["folder"]:
                x, y = None, None
            database.execute(
                "UPDATE materials SET folder = ?, name = ?, ui = ?, x = ?, y = ? WHERE id = ?",
                (
                    current["folder"] if folder is None else folder,
                    current["name"] if name is None else title(name),
                    current["ui"] if ui is None else int(ui),
                    x, y, material_id,
                ),
            )
            return self.version(database, material_id)

    def atlas_members(self, database, atlas_id):
        return [
            self.version(database, row["material"], row["version"])
            for row in database.execute(
                """SELECT v.material, m.version FROM members m JOIN versions v ON v.id = m.version
                   WHERE m.atlas = ? ORDER BY m.ordinal""",
                (atlas_id,),
            )
        ]

    def create_atlas(self, name, folder, selected, contract):
        limit = contract["atlasMemberLimit"]
        if not isinstance(selected, list) or not 1 <= len(selected) <= limit:
            raise LibraryError(f"请选择 1–{limit} 个图集成员")
        if not all(isinstance(item, str) and ID_PATTERN.fullmatch(item) for item in selected):
            raise LibraryError("图集成员编号无效")
        if len(selected) != len(set(selected)):
            raise LibraryError("图集成员重复")
        atlas_id = uuid4().hex
        with self.connect(write=True) as database:
            self.folder(database, folder)
            members = [self.version(database, item) for item in selected]
            if any(item["folder"] != folder for item in members):
                raise LibraryError("请使用同一个文件夹内的素材")
            kind = "ui" if all(item["ui"] and item["width"] for item in members) else "resource"
            database.execute("INSERT INTO atlases VALUES (?, ?, ?, ?)", (atlas_id, title(name), folder, kind))
            database.executemany(
                "INSERT INTO members VALUES (?, ?, ?)",
                [(atlas_id, ordinal, item["version"]) for ordinal, item in enumerate(members)],
            )
        return {"id": atlas_id, "kind": kind}

    def dissolve_atlas(self, atlas_id):
        with self.connect(write=True) as database:
            removed = database.execute(
                "DELETE FROM atlases WHERE id = ? AND folder IN (SELECT id FROM active_folders)",
                (atlas_id,),
            )
            if removed.rowcount != 1:
                raise LibraryError("找不到图集")

    def source_scope(self, scope, version=None):
        identifier(scope)
        with self.connect() as database:
            atlas = database.execute("SELECT * FROM atlases WHERE id = ?", (scope,)).fetchone()
            if atlas:
                return {**dict(atlas), "members": self.atlas_members(database, scope)}
            asset = self.version(database, scope, version)
            return {
                "id": scope, "name": asset["name"],
                "kind": "ui" if asset["ui"] else "resource", "members": [asset],
            }

    def placement_directory(self, folder):
        if not isinstance(folder, str):
            raise LibraryError("放置位置无效")
        if folder in {"", "."}:
            return self.placed
        parts = folder.split("/")
        if any(part in {"", ".", ".."} or portable_leaf(part) != part for part in parts):
            raise LibraryError("请输入素材库内的相对文件夹路径")
        target = self.placed.joinpath(*parts)
        if not target.resolve().is_relative_to(self.placed):
            raise LibraryError("放置位置必须位于素材库内")
        target.mkdir(parents=True, exist_ok=True)
        return target

    def place(self, scope, folder, version=None):
        """Copy originals to a user-visible local folder with no replacement."""
        source = self.source_scope(scope, version)
        target = self.placement_directory(folder)
        entries = []
        for member in source["members"]:
            original = self.object_path(member["sha256"])
            if not original.is_file() or sha_file(original) != member["sha256"]:
                raise LibraryError("本地原文件缺失或校验失败")
            destination = target / portable_leaf(member["filename"])
            stage = self.incoming / uuid4().hex
            try:
                shutil.copyfile(original, stage)
                if sha_file(stage) != member["sha256"]:
                    raise LibraryError("放置副本校验失败")
                entries.append(self.link_placement(stage, destination, member))
            finally:
                stage.unlink(missing_ok=True)
        return entries

    def link_placement(self, stage, destination, member):
        base = destination
        duplicate = 0
        while True:
            try:
                os.link(stage, destination)
                break
            except FileExistsError:
                if (
                    destination.is_file() and not destination.is_symlink()
                    and sha_file(destination) == member["sha256"]
                ):
                    break
                duplicate += 1
                destination = base.with_name(
                    f"{base.stem[:35]}-{member['sha256'][:8]}-{duplicate}{base.suffix[:20]}"
                )
        return {
            "member": member["id"], "version": member["version"], "sha256": member["sha256"],
            "path": destination.relative_to(self.root).as_posix(),
        }

    def split_records(self, scope):
        with self.connect() as database:
            ids = database.execute(
                "SELECT id FROM splits WHERE scope = ? ORDER BY rowid DESC", (scope,)
            ).fetchall()
        return [self.split_record(row["id"]) for row in ids]

    def split_record(self, split_id):
        manifest = self.split_root / identifier(split_id) / "manifest.json"
        if not manifest.is_file():
            raise LibraryError("找不到拆分结果")
        return json.loads(manifest.read_text(encoding="utf-8"))
