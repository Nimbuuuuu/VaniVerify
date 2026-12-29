# Security Policy

## Supported Versions

Only the latest `v3.x` open-source release is actively maintained.

## Architectural Security Controls

- `contextIsolation: true` and `nodeIntegration: false` on all Electron windows and `WebContentsView` surfaces.
- Strictly scoped `contextBridge` APIs in `electron/preload.cjs` with IPC sender validation (`event.sender === mainWin.webContents`).
- Embedded Swecha browser uses a partitioned session (`persist:swecha`), blocks unsafe permissions (camera, microphone, geolocation), and enforces navigation allowlisting.
- GitHub Releases updater restricts download URLs to trusted GitHub Release origins, streams artifacts to disk with size bounds, and validates SHA-512/SHA-256 checksums before execution.

## Reporting a Vulnerability

Please report security issues responsibly via GitHub Security Advisories or private contact with the repository maintainers rather than disclosing exploitable details publicly before a fix is released.
