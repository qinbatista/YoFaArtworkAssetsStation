"""Loopback HTTP boundary for the standalone material workspace."""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
import json
import mimetypes
import re
import shutil
import sqlite3
from urllib.parse import parse_qs, quote, urlsplit

from .alignment import PROJECT
from .library import LibraryError, ROOT_FOLDER, identifier
from .presentation import WORKSPACES, presentation_file
from .splitting import open_pixels, split_scope


STATIC = {
    "/": "index.html",
    "/ui": "index.html",
    "/station.css": "station.css",
    "/station.js": "station.js",
    "/board.js": "board.js",
}
GUIDES = {"assets-management", "asset-atlas-split", "ui-split", "ui-collection-split"}
MATERIAL_ROUTE = re.compile(r"/api/materials/([a-f0-9]{32})(?:/(preview|original))?")
FOLDER_ROUTE = re.compile(r"/api/folders/([a-f0-9]{32})")
ATLAS_ROUTE = re.compile(r"/api/atlases/([a-f0-9]{32})")
SPLIT_FILE = re.compile(
    r"/api/split-files/([a-f0-9]{32})/(manifest\.json|[a-f0-9]{32}-[a-f0-9]{32}\.psd|components/[a-f0-9]{64}\.png)"
)


class StationServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, port, library, alignment):
        super().__init__(("127.0.0.1", port), StationHandler)
        self.library = library
        self.alignment = alignment
        port = self.server_address[1]
        self.hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}


class StationHandler(BaseHTTPRequestHandler):
    @property
    def library(self):
        return self.server.library

    def log_message(self, message, *args):
        # Paths may include local filenames. User-visible failures return through JSON.
        return

    def receive(self, mutation=False):
        if self.headers.get("Host") not in self.server.hosts:
            self.send_json({"error": "请通过本机地址打开素材站"}, 403)
            return False
        origin = self.headers.get("Origin")
        if mutation and (
            self.headers.get("X-Artwork-Station") != "1"
            or (origin and origin != f"http://{self.headers.get('Host')}")
            or self.headers.get("Sec-Fetch-Site") == "cross-site"
        ):
            self.send_json({"error": "仅允许素材站本地请求"}, 403)
            return False
        self.connection.settimeout(30)
        return True

    def response(self, status, content_type, size, disposition=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(size))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; img-src 'self' blob:; style-src 'self' 'unsafe-inline'; "
            "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
        )
        if disposition:
            self.send_header("Content-Disposition", disposition)
        self.end_headers()

    def send_json(self, value, status=200):
        data = json.dumps(value, ensure_ascii=False).encode("utf-8")
        self.response(status, "application/json; charset=utf-8", len(data))
        self.wfile.write(data)

    def send_file(self, path, content_type, download=None):
        with path.open("rb") as source:
            size = path.stat().st_size
            disposition = f"attachment; filename*=UTF-8''{quote(download, safe='')}" if download else None
            self.response(200, content_type, size, disposition)
            shutil.copyfileobj(source, self.wfile)

    def json_body(self):
        length = self.content_length()
        if not 0 < length <= 1024 * 1024:
            raise LibraryError("请求内容长度无效")
        data = json.loads(self.rfile.read(length))
        if not isinstance(data, dict):
            raise LibraryError("请求需要 JSON 对象")
        return data

    def content_length(self):
        try:
            return int(self.headers.get("Content-Length", ""))
        except ValueError as error:
            raise LibraryError("缺少有效的内容长度") from error

    def dispatch(self, handler, *, mutation=False):
        try:
            if self.receive(mutation=mutation):
                request = urlsplit(self.path)
                query = {key: values[0] for key, values in parse_qs(request.query).items()}
                handler(request.path, query)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except (LibraryError, ValueError, FileNotFoundError) as error:
            self.send_json({"error": str(error)}, 400)
        except sqlite3.IntegrityError:
            self.send_json({"error": "存在同名文件夹或素材关联冲突"}, 409)
        except ImportError:
            self.send_json({"error": "请先安装 requirements.txt 中的图片与 PSD 依赖"}, 503)
        except OSError as error:
            self.send_json({"error": f"本地文件操作失败: {error}"}, 500)

    def do_GET(self):
        self.dispatch(self.read_route)

    def do_POST(self):
        self.dispatch(self.write_route, mutation=True)

    def read_route(self, path, query):
        if path in STATIC:
            filename = STATIC[path]
            content_type = mimetypes.guess_type(filename)[0] or "application/octet-stream"
            return self.send_file(PROJECT / "website" / filename, f"{content_type}; charset=utf-8")
        presentation = presentation_file(path, self.server.alignment)
        if presentation:
            media_type = "text/css" if presentation.suffix == ".css" else "text/javascript"
            return self.send_file(presentation, f"{media_type}; charset=utf-8")
        if path == "/api/library":
            state = self.library.catalog()
            return self.send_json({
                **state, "alignment": self.server.alignment.current(),
                "workspaces": [
                    {"game": slug, "name": name, "folder": f"workspace-{slug}"}
                    for slug, name in WORKSPACES.items()
                ],
            })
        if path == "/api/inspect":
            scope = query.get("id")
            result = self.library.source_scope(scope, query.get("version"))
            result["splits"] = self.library.split_records(scope)
            return self.send_json(result)
        if path.startswith("/guide/") and path[7:] in GUIDES:
            return self.send_file(PROJECT / "skills" / path[7:] / "SKILL.md", "text/plain; charset=utf-8")
        material = MATERIAL_ROUTE.fullmatch(path)
        if material:
            material_id, action = material.groups()
            item = self.library.material(material_id, query.get("version"))
            if action == "original":
                return self.send_file(
                    self.library.object_path(item["sha256"]), "application/octet-stream", item["filename"],
                )
            if action == "preview":
                return self.preview(item, full=query.get("full") == "1")
            return self.send_json(item)
        split = SPLIT_FILE.fullmatch(path)
        if split:
            split_id, filename = split.groups()
            source = self.library.split_root / split_id / filename
            if filename.endswith(".png") and query.get("download") != "1":
                return self.send_file(source, "image/png")
            return self.send_file(source, "application/octet-stream", filename.rsplit("/", 1)[-1])
        self.send_json({"error": "找不到页面"}, 404)

    def preview(self, item, *, full=False):
        image = open_pixels(self.library, item, self.server.alignment.current())
        limit = 1600 if full else 520
        image.thumbnail((limit, limit))
        buffer = BytesIO()
        image.save(buffer, format="WEBP", lossless=True)
        data = buffer.getvalue()
        self.response(200, "image/webp", len(data))
        self.wfile.write(data)

    def write_route(self, path, query):
        if path == "/api/materials":
            item = self.library.save_original(
                self.rfile, self.content_length(), filename=query.get("name"),
                folder=query.get("folder", ROOT_FOLDER), upload_id=query.get("upload"),
                contract=self.server.alignment.current(),
                material_id=query.get("material"), expected=query.get("expected"),
            )
            return self.send_json(item, 201)
        body = self.json_body()
        if path == "/api/workspaces":
            slug = body.get("game")
            if not isinstance(slug, str) or slug not in WORKSPACES:
                raise LibraryError("找不到游戏素材工作区")
            folder = self.library.ensure_workspace(slug, WORKSPACES[slug])
            return self.send_json({"id": folder})
        if path == "/api/folders":
            folder = self.library.create_folder(body.get("name"), body.get("parent", ROOT_FOLDER))
            return self.send_json({"id": folder}, 201)
        folder = FOLDER_ROUTE.fullmatch(path)
        if folder:
            self.library.rename_folder(folder[1], body.get("name"))
            return self.send_json({"id": folder[1]})
        material = MATERIAL_ROUTE.fullmatch(path)
        if material and material[2] is None:
            item = self.library.update_material(
                material[1], folder=body.get("folder"), name=body.get("name"),
                ui=body.get("ui"), position=body.get("position"),
            )
            return self.send_json(item)
        if path == "/api/atlases":
            atlas = self.library.create_atlas(
                body.get("name"), body.get("folder", ROOT_FOLDER), body.get("members"),
                self.server.alignment.current(),
            )
            return self.send_json(atlas, 201)
        atlas = ATLAS_ROUTE.fullmatch(path)
        if atlas and body == {"dissolve": True}:
            self.library.dissolve_atlas(atlas[1])
            return self.send_json({"id": atlas[1]})
        if path == "/api/place":
            files = self.library.place(identifier(body.get("id")), body.get("folder", ""), body.get("version"))
            return self.send_json({"files": files}, 201)
        if path == "/api/split":
            result = split_scope(
                self.library, body.get("id"), body.get("plan"), self.server.alignment.current(),
                version=body.get("version"),
            )
            return self.send_json(result, 201)
        self.send_json({"error": "找不到操作"}, 404)


def serve(port, library, alignment):
    with StationServer(port, library, alignment) as server:
        print(f"http://127.0.0.1:{server.server_address[1]}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
