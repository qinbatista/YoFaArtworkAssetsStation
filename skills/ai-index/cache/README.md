# Cache ownership

`Cache/temp-*` holds isolated task, test and verification output. Allocate through the local Workflow tool when available. Move final deliverables to their declared owners before releasing the run. The ignored `current.json` is a replaceable Cache inventory.

`Library/` and any configured library root own actual local material data. The native `.venv/` owns installed runtime dependencies. Test copies and captured output belong in an isolated Cache run.
