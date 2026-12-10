# Website

[Server](../../station/server.py) owns the loopback API and serves the [browser workspace](../../website/index.html). The [frontend](../../website/station.js) opens the root material collection and binds the YoFaAssets folder grid, preview, and context menus to the same local storage and split owners as the CLI. The [canvas adapter](../../website/board.js) uses the source canvas classes in a shadow root. Keep file intake, feedback, and saved coordinates bound to the actual request.

Leave the collection and canvas surfaces blank until they contain records. Use the context menu for folder creation and file selection. Continue to accept dropped and pasted files on the open surface.

[Presentation](../../station/presentation.py) owns the exact source stylesheet routes and offline bundle. Compare the rendered home with the original folder collection inside a game. Check canvas, preview, header, and card access at shared desktop and narrow widths. Use the [website acceptance route](verification.md) for rendered checks.
