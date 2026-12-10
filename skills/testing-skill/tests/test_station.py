"""Exercise the real loopback server, saved files and CLI split entry point."""

from contextlib import contextmanager
import hashlib
from io import BytesIO
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from threading import Thread
import unittest
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from uuid import uuid4

from PIL import Image, ImageChops, ImageDraw
from psd_tools import PSDImage

from station.alignment import Alignment, BUNDLE, POLICY_SOURCES, PROJECT, RULE_SOURCES
from station.library import Library, sha_file
from station.presentation import BUNDLED, STYLES, THEME
from station.server import StationServer
from station.splitting import visible_match


def artwork(offset):
    image = Image.new("RGBA", (26, 18))
    draw = ImageDraw.Draw(image)
    draw.rectangle((offset, 4, offset + 4, 10), fill=(36, 173, 145, 207))
    draw.rectangle((offset + 1, 5, offset + 3, 7), fill=(220, 252, 238, 255))
    draw.rectangle((11, 12, 14, 15), fill=(232, 190, 100, 255))
    output = BytesIO()
    image.save(output, format="PNG")
    return image, output.getvalue()


class ArtworkStationTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory(dir=os.environ["STATION_TEST_ROOT"])))
        self.library = self.root / "library"

    @contextmanager
    def website(self, alignment=None):
        with StationServer(0, Library(self.library), alignment or Alignment(standalone=True)) as server:
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            self.url = "http://127.0.0.1:" + str(server.server_address[1])
            try:
                yield
            finally:
                server.shutdown()
                thread.join()

    def request(self, route, body=None, *, origin=None):
        headers = {"X-Artwork-Station": "1"}
        if origin:
            headers["Origin"] = origin
        if isinstance(body, dict):
            headers["Content-Type"] = "application/json"
            body = json.dumps(body).encode()
        with urlopen(Request(self.url + route, data=body, headers=headers), timeout=15) as response:
            mime = response.headers.get_content_type()
            return json.load(response) if mime == "application/json" else response.read()

    def upload(self, payload, filename, folder, **query):
        params = {"upload": uuid4().hex, "name": filename, "folder": folder, **query}
        return self.request("/api/materials?" + urlencode(params), payload)

    def cli(self, *args):
        command = [
            sys.executable, "-B", str(PROJECT / "bin/artwork_station.py"),
            "--library", str(self.library), "--standalone", *args,
        ]
        run = subprocess.run(command, cwd=self.root, capture_output=True, text=True, timeout=30)
        self.assertEqual(run.returncode, 0, run.stderr)
        return json.loads(run.stdout)

    def test_local_upload_version_classification_placement_and_restart(self):
        _, image = artwork(3)
        with self.website():
            page = self.request("/ui")
            self.assertIn(b"YoFaArtworkAssetsStation", page)
            self.assertIn(b'id="folderGrid"', page)
            self.assertNotIn(b'id="gameGrid"', page)
            self.assertNotIn(b'id="emptyState"', page)
            self.assertEqual(self.request("/"), page)
            self.assertIn(b"splitEditor", self.request("/station.js"))
            empty_catalog = self.request("/api/library")
            self.assertEqual(empty_catalog["alignment"]["status"], "bundled")
            self.assertEqual([entry["id"] for entry in empty_catalog["folders"]], ["root"])
            folder = self.request("/api/folders", {"parent": "root", "name": "图标"})["id"]
            upload = uuid4().hex
            item = self.upload(image, "树.png", folder, upload=upload)
            self.assertEqual(self.upload(image, "树.png", folder, upload=upload)["id"], item["id"])
            self.request("/api/folders/" + folder, {"name": "树与图标"})
            empty = self.upload(b"", "空文件.data", folder)
            self.assertEqual(self.request("/api/materials/" + empty["id"] + "/original"), b"")
            self.request("/api/materials/" + item["id"], {"ui": True, "position": [51, 73]})
            resource = self.request("/api/atlases", {
                "name": "素材", "folder": folder, "members": [item["id"], empty["id"]],
            })
            self.assertEqual(resource["kind"], "resource")
            ui = self.request("/api/atlases", {
                "name": "UI", "folder": folder, "members": [item["id"]],
            })
            self.assertEqual(ui["kind"], "ui")
            _, revision = artwork(15)
            v2 = self.upload(revision, "树.png", folder, material=item["id"], expected=item["version"])
            self.assertNotEqual(v2["version"], item["version"])
            with self.assertRaises(HTTPError) as invalid:
                self.request("/api/place", {"id": ui["id"], "folder": "../foreign"})
            self.assertEqual(invalid.exception.code, 400)
            invalid.exception.close()
            with self.assertRaises(HTTPError) as cross_origin:
                self.request("/api/folders", {"name": "Foreign"}, origin="https://example.invalid")
            self.assertEqual(cross_origin.exception.code, 403)
            cross_origin.exception.close()
            placed = self.request("/api/place", {"id": ui["id"], "folder": "export/icons"})
            added = self.request("/api/place", {"id": item["id"], "folder": "export/icons"})
            self.assertNotEqual(placed["files"][0]["path"], added["files"][0]["path"])
            self.assertEqual((self.library / placed["files"][0]["path"]).read_bytes(), image)
            self.assertEqual((self.library / added["files"][0]["path"]).read_bytes(), revision)
            manifest = self.cli("split", resource["id"], "--grid", "2", "2")
            self.assertEqual(len(manifest["members"][0]["layers"]), 4)
            self.assertEqual(manifest["pending"][0]["id"], empty["id"])
            self.assertIsNone(manifest["members"][0]["psd"])
            self.assertTrue(manifest["members"][0]["matchesSource"])
        with self.website():
            catalog = self.request("/api/library")
            reopened = next(asset for asset in catalog["materials"] if asset["id"] == item["id"])
            self.assertEqual([reopened["x"], reopened["y"], reopened["folder"]], [51, 73, folder])
            self.assertEqual(reopened["version"], v2["version"])
            self.assertEqual((reopened["versionNumber"], reopened["versionCount"]), (2, 2))
            self.assertIn({"id": folder, "name": "树与图标", "parent": "root"}, catalog["folders"])
            inspection = self.request("/api/inspect?id=" + ui["id"])
            self.assertEqual(inspection["members"][0]["version"], item["version"])
            self.assertEqual(self.request("/api/materials/" + item["id"] + "/original"), revision)

    def test_deleted_folder_survives_reopen_and_restores_its_contents(self):
        _, image = artwork(3)
        with self.website():
            parent = self.request("/api/folders", {"name": "图标"})["id"]
            child = self.request("/api/folders", {"name": "角色", "parent": parent})["id"]
            asset = self.upload(image, "角色.png", child)
            atlas = self.request("/api/atlases", {
                "name": "图集", "folder": child, "members": [asset["id"]],
            })
            endpoint = "/api/folders/" + parent
            self.request(endpoint + "/trash", {})
            self.request(endpoint + "/trash", {})
            catalog = self.request("/api/library")
            self.assertEqual([item["id"] for item in catalog["folders"]], ["root"])
            self.assertEqual(catalog["materials"], [])
            self.assertEqual(catalog["atlases"], [])
            with self.assertRaises(HTTPError) as archived:
                self.request("/api/atlases/" + atlas["id"], {"dissolve": True})
            self.assertEqual(archived.exception.code, 400)
            archived.exception.close()
            replacement = self.request("/api/folders", {"name": "图标"})["id"]

        self.assertEqual([folder["id"] for folder in self.cli("trash")["folders"]], [parent])
        restored = self.cli("trash", "--restore", parent)
        self.assertEqual(restored, {"id": parent, "name": "图标 (2)", "parent": "root"})
        with self.website():
            catalog = self.request("/api/library")
            folders = {item["id"]: item for item in catalog["folders"]}
            self.assertEqual(folders[replacement]["name"], "图标")
            self.assertEqual(folders[parent], restored)
            self.assertEqual(folders[child]["parent"], parent)
            self.assertEqual(catalog["materials"][0]["version"], asset["version"])
            self.assertEqual(catalog["atlases"][0]["members"][0]["version"], asset["version"])
            self.assertEqual(self.request("/api/materials/" + asset["id"] + "/original"), image)
            self.request(endpoint + "/trash", {})
            self.assertEqual(self.request(endpoint + "/restore", {}), restored)
        self.assertEqual(self.cli("trash")["folders"], [])

    def test_ui_collection_writes_editable_layers_at_independent_positions(self):
        with self.website():
            sources = [artwork(2), artwork(17)]
            assets = [
                self.upload(data, f"界面{index}.png", "root") for index, (_, data) in enumerate(sources)
            ]
            for asset in assets:
                self.request("/api/materials/" + asset["id"], {"ui": True})
            atlas = self.request("/api/atlases", {
                "name": "共享图标", "members": [asset["id"] for asset in assets],
            })
            plans = []
            for asset, x in zip(assets, (2, 17)):
                plans.append({
                    "id": asset["id"], "version": asset["version"], "sha256": asset["sha256"],
                    "parts": [
                        {"name": "共享徽章", "bounds": [x, 4, 5, 7]},
                        {"name": "底板", "bounds": [11, 12, 4, 4]},
                    ],
                })
            plan = self.root / "reviewed.json"
            plan.write_text(json.dumps({"members": plans}), encoding="utf-8")
            output = self.cli("split", atlas["id"], "--plan", str(plan))
            self.assertEqual(output["pending"], [])
            self.assertEqual(len(output["members"]), 2)
            directory = Path(output["outputPath"])
            self.assertEqual(len(list((directory / "components").iterdir())), 2)
            for member, (original, native), expected_x in zip(output["members"], sources, (2, 17)):
                self.assertTrue(member["matchesSource"])
                self.assertEqual(hashlib.sha256(native).hexdigest(), member["sha256"])
                psd = directory / member["psd"]
                self.assertEqual(sha_file(psd), member["psdSha256"])
                document = PSDImage.open(psd)
                self.assertEqual(document.size, original.size)
                self.assertEqual([(layer.name, layer.left, layer.top) for layer in document],
                                 [("共享徽章", expected_x, 4), ("底板", 11, 12)])
                self.assertTrue(visible_match(original, document.composite(force=True).convert("RGBA")))
                preview = document.topil().convert("RGBA")
                self.assertEqual(preview.getchannel("A").tobytes(), original.getchannel("A").tobytes())
                # PSD previews round 8-bit RGB when storing and removing the white matte.
                delta = ImageChops.difference(preview.convert("RGBa"), original.convert("RGBa"))
                self.assertTrue(all(high <= 1 for _, high in delta.getextrema()))
                with Image.open(psd) as independent:
                    self.assertEqual(independent.size, original.size)
                part = member["layers"][0]
                self.assertEqual(sha_file(directory / part["file"]), part["sha256"])
                with Image.open(directory / part["file"]) as png:
                    self.assertTrue(visible_match(original.crop((expected_x, 4, expected_x + 5, 11)), png))
            recorded = self.request("/api/inspect?id=" + atlas["id"])
            self.assertEqual(recorded["splits"][0]["id"], output["id"])
            self.assertEqual(self.request("/api/split-files/" + output["id"] + "/" + output["members"][0]["psd"]),
                             (directory / output["members"][0]["psd"]).read_bytes())
            self.assertEqual(len(list((directory.parent.parent / ".incoming").iterdir())), 0)

    def test_alignment_updates_live_limits_and_falls_back_when_unavailable(self):
        source = self.root / "YoFaAssets"
        files = {name: "# Workflow\n" for name in RULE_SOURCES}
        files.update({
            "bin/yofa_assets.py": "",
            POLICY_SOURCES[0]: (
                "UI_ATLAS_SCHEMA = 20\nRESOURCE_COLLECTION_SCHEMA = 25\n"
                "def validate_atlas(atlas):\n    members = atlas['members']\n"
                "    if not 1 <= len(members) <= 2: raise ValueError()\n"
            ),
            POLICY_SOURCES[1]: "UI_IMAGE_MARK_SCHEMA = 5\n",
            POLICY_SOURCES[2]: "IMAGE_SUFFIXES = {'.png'}\nMAX_PIXELS = 300\nMAX_LAYER_PIXELS = 400\n",
        })
        for name, content in files.items():
            path = source / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content, encoding="utf-8")
        alignment = Alignment(source)
        initial = alignment.current()
        self.assertEqual(initial["status"], "aligned")
        self.assertEqual(initial["atlasMemberLimit"], 2)
        atlas_policy = source / POLICY_SOURCES[0]
        atlas_policy.write_text(files[POLICY_SOURCES[0]].replace("<= 2", "<= 3"), encoding="utf-8")
        self.assertEqual(alignment.current()["atlasMemberLimit"], 3)
        # Only the declarative contract is read. This invalid source forces the offline contract.
        atlas_policy.write_text("invalid !!!", encoding="utf-8")
        fallback = alignment.current()
        self.assertEqual(fallback["status"], "bundled")
        self.assertEqual(fallback["atlasMemberLimit"], json.loads(BUNDLE.read_text())["atlasMemberLimit"])

    def test_original_styles_load_live_and_fall_back_to_the_bundle(self):
        recorded = json.loads((BUNDLED / "source.json").read_text(encoding="utf-8"))["sha256"]
        routes = {**STYLES, THEME: THEME.lstrip("/")}
        self.assertEqual(set(routes.values()), set(recorded))
        source = self.root / "YoFaAssets"
        url = "/ui/materials.css"
        style = source / "website" / routes[url]
        style.parent.mkdir(parents=True)
        style.write_bytes(b".material-folder { color: white; }")
        with self.website(Alignment(source)):
            self.assertEqual(self.request(url), style.read_bytes())
            style.write_bytes(b".material-folder { color: yellow; }")
            self.assertEqual(self.request(url), style.read_bytes())
            style.unlink()
            self.assertEqual(self.request(url), (BUNDLED / routes[url]).read_bytes())
        with self.website():
            for route, relative in routes.items():
                self.assertEqual(hashlib.sha256(self.request(route)).hexdigest(), recorded[relative])
