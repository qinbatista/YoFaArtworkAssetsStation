"""Source stylesheet routes for the local edition of the YoFaAssets material page."""

from .alignment import PROJECT


WORKSPACES = {
    "spritetamer": "训灵师",
    "gold-rush": "淘金热",
    "bullet-time": "子弹时间",
}

STYLES = {
    **{f"/shared/{name}.css": f"shared/{name}.css" for name in (
        "glass", "glass-home", "glass-workspaces", "glass-tools", "tabs",
    )},
    **{f"/ui/{name}.css": f"ui-gallery/{name}.css" for name in ("styles", "materials", "detail")},
    "/library-home/navigation.css": "library-home/navigation.css",
    "/library-home/global-sync.css": "library-home/global-sync.css",
    "/planning/editor.css": "planning/editor.css",
}

THEME = "/shared/glass-theme.js"
BUNDLED = PROJECT / "website" / "yofa"


def presentation_file(route, alignment):
    if route == THEME:
        return BUNDLED / "shared/glass-theme.js"
    relative = STYLES.get(route)
    if relative is None:
        return None
    if alignment.source is not None:
        try:
            root = (alignment.source / "website").resolve(strict=True)
            current = (root / relative).resolve(strict=True)
            if current.is_relative_to(root) and current.is_file():
                return current
        except OSError:
            pass
    return BUNDLED / relative
