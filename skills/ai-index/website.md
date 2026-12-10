# Website

[Server](../../station/server.py) owns the loopback API and serves the [browser workspace](../../website/index.html). The [frontend](../../website/station.js) binds the YoFaAssets game, folder, preview, and context menu structure to the same local storage and split owners as the CLI. The [canvas adapter](../../website/board.js) uses the source canvas classes in a shadow root. Keep file intake, feedback, and saved coordinates bound to the actual request.

[Presentation](../../station/presentation.py) owns the exact source stylesheet routes and offline bundle. Compare the rendered home, folder, canvas, and preview with the matching YoFaAssets views at a shared viewport. Check the header, canvas, and card access on narrow screens. Use the [website acceptance route](verification.md) for rendered checks.
