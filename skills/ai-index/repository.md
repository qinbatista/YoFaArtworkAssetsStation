# Repository and data ownership

Track the runnable source, English project Skills, contract bundle and focused tests in Git. The default `Library/` directory contains original bytes, catalog metadata, placement copies, and split outputs. A custom library root has the same ownership.

Retain actual runtime dependencies in the ignored local `.venv/` when installed. Deliver source independently of these local directories. Use the [Cache contract](cache/README.md) for isolated test execution and temporary artifacts.
