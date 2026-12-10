# Structure

[CLI](../../bin/artwork_station.py) binds the local library and alignment source. The `station/` Python modules own persistence, splitting, and the HTTP boundary. The `website/` directory owns the browser interface. Each local Skill links to its actual entry point and artifact owner.

Reuse the same library transactions for CLI and web operations. Keep platform-specific behavior out of shared business logic when portable Python interfaces suffice.
