# Material library

[Library](../../station/library.py) owns originals, immutable versions, folders, atlas membership, and coordinate placement. Follow [Assets Management](../assets-management/SKILL.md). An upload binds its request ID to original bytes. A later version changes the current pointer while atlas membership remains pinned to the selected version.

The browser and CLI select retained versions through the same catalog. Folder moves update metadata and start a new canvas position. File placement produces verified copies under the library's `placed/` directory with conflict-safe filenames.

The site opens the single local root directly. Existing folder, material, and atlas IDs remain stable. Links with a legacy game parameter resolve through an existing folder ID. Legacy workspace folders with content appear as stored folders, and empty ones are omitted from the site.

Folder deletion transactionally detaches the subtree from the active catalog. The trash record retains its original parent. Restoration uses that parent when available and chooses a distinct name if the original is occupied. Originals, versions, atlas bindings, and split records retain their identities.
