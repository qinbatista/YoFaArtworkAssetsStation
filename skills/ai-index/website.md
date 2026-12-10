# Website

[Server](../../station/server.py) owns the loopback API and serves the [browser workspace](../../website/index.html). The [frontend](../../website/station.js) opens the root material collection and binds the YoFaAssets folder grid, preview, and context menus to the same local storage and split owners as the CLI. The [canvas adapter](../../website/board.js) uses the source canvas classes in a shadow root. Keep file intake, feedback, and saved coordinates bound to the actual request.

Leave the collection and canvas surfaces blank until they contain records. The collection background menu offers folder creation. A folder card offers rename and delete. Its deletion notice provides undo. The canvas owns import, file drop and paste, grouping, and split actions. Open retained root materials through their collection card.

Use a compact input and visible submit action for single-field dialogs. Keep dialog content and validation feedback above the inherited glass background layer.

[Presentation](../../station/presentation.py) owns the exact source stylesheet routes and offline bundle. Compare the rendered home with the original folder collection inside a game. Check canvas, preview, header, and card access at shared desktop and narrow widths. Use the [website acceptance route](verification.md) for rendered checks.
