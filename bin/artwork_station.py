"""Run the local website or inspect, place and split retained materials."""

import argparse
import json
from pathlib import Path
import sqlite3
import sys


sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from station.alignment import Alignment, BUNDLE, PROJECT, read_upstream
from station.library import Library, LibraryError
from station.server import serve
from station.splitting import split_scope


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--library", type=Path, default=PROJECT / "Library")
    parser.add_argument("--yofa-assets", type=Path, help="Read rules from this YoFaAssets checkout")
    parser.add_argument("--standalone", action="store_true", help="Use the bundled rules")
    commands = parser.add_subparsers(dest="command", required=True)
    site = commands.add_parser("serve", help="Start the loopback website")
    site.add_argument("--port", type=int, default=9011)
    align = commands.add_parser("align", help="Read the effective YoFaAssets rules")
    align.add_argument("--write-bundle", action="store_true", help="Refresh the maintained offline defaults")
    trash = commands.add_parser("trash", help="List or restore deleted folders")
    trash.add_argument("--restore", metavar="FOLDER_ID")
    for name in ("inspect", "split", "place"):
        command = commands.add_parser(name)
        command.add_argument("id", help="Material or atlas ID from the website")
        command.add_argument("--version", help="Select a retained material version")
        if name == "split":
            choice = command.add_mutually_exclusive_group(required=True)
            choice.add_argument("--plan", type=Path)
            choice.add_argument("--grid", nargs=2, type=int, metavar=("COLUMNS", "ROWS"))
            command.add_argument("--member", action="append", help="Select one or more image members for a grid")
        if name == "place":
            command.add_argument("--folder", default="", help="Relative directory under the library's placed folder")
    return parser.parse_args()


def print_json(value):
    # ASCII escapes keep the machine-readable output portable across console encodings.
    print(json.dumps(value, indent=2))


def main():
    options = arguments()
    try:
        if options.command == "align" and options.write_bundle:
            if options.yofa_assets is None or options.standalone:
                raise LibraryError("--write-bundle requires --yofa-assets")
            contract = read_upstream(options.yofa_assets)
            BUNDLE.write_text(json.dumps(contract, indent=2) + "\n", encoding="utf-8")
            print_json(contract)
            return 0
        alignment = Alignment(options.yofa_assets, standalone=options.standalone)
        if options.command == "align":
            print_json(alignment.current())
            return 0
        library = Library(options.library)
        if options.command == "serve":
            serve(options.port, library, alignment)
        elif options.command == "trash":
            if options.restore:
                print_json(library.restore_folder(options.restore))
            else:
                print_json({"folders": library.trashed_folders()})
        elif options.command == "inspect":
            scope = library.source_scope(options.id, options.version)
            for member in scope["members"]:
                member["originalPath"] = str(library.object_path(member["sha256"]))
            print_json({**scope, "splits": library.split_records(options.id)})
        elif options.command == "place":
            print_json({"files": library.place(options.id, options.folder, options.version)})
        elif options.command == "split":
            if options.plan:
                if options.member:
                    raise LibraryError("--member applies to --grid")
                mask_root = options.plan.resolve().parent
                plan = json.loads(options.plan.read_text(encoding="utf-8"))
            else:
                mask_root = None
                scope = library.source_scope(options.id, options.version)
                chosen = set(options.member or [item["id"] for item in scope["members"] if item["width"]])
                known = {item["id"] for item in scope["members"] if item["width"]}
                if not chosen or not chosen <= known:
                    raise LibraryError("Choose decodable image members from the inspected scope")
                plan = {"members": [
                    {"id": item["id"], "version": item["version"], "sha256": item["sha256"], "grid": options.grid}
                    for item in scope["members"] if item["id"] in chosen
                ]}
            result = split_scope(
                library, options.id, plan, alignment.current(),
                version=options.version, mask_root=mask_root,
            )
            print_json({**result, "outputPath": str(library.split_root / result["id"])})
        return 0
    except (LibraryError, ValueError, OSError, sqlite3.Error, ImportError) as error:
        print(str(error), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
