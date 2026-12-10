# Material library

[Library](../../station/library.py) owns originals, immutable versions, folders, atlas membership, and coordinate placement. Follow [Assets Management](../assets-management/SKILL.md). An upload binds its request ID to original bytes. A later version changes the current pointer while atlas membership remains pinned to the selected version.

The browser and CLI select retained versions through the same catalog. Folder moves update metadata and start a new canvas position. File placement produces verified copies under the library's `placed/` directory with conflict-safe filenames.

The original game selectors open separate local folder roots. Opening a game creates its root if necessary. Existing standalone folders and materials remain accessible from the local workspace and retained IDs are stable when a folder is renamed.
