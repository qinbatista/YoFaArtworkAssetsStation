# Website

[Server](../../station/server.py) owns the loopback API and serves the [browser workspace](../../website/index.html). The [frontend](../../website/station.js) calls the same storage and split owners as the CLI. Keep immediate file intake, pending controls, and explicit errors bound to the actual request.

On small screens, keep the app header contained and allow the canvas viewport to scroll within its region. Use the [website acceptance route](verification.md) for rendered checks.
