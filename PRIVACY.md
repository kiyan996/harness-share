# Privacy and data handling

Harness Share is local-only software. This document describes the behavior of the public macOS package; it is not a claim about a modified third-party build.

## Data the package handles

- Text, links, images, files, and folders that you explicitly choose in the macOS Share menu.
- Harness workspace identifiers, project titles, session identifiers/titles, and workspace absolute paths needed to display the destination picker and identify the Desktop workspace; these values stay on the local computer.
- A random loopback authentication token generated on the local computer.

## Where data goes

| Data | Destination |
|---|---|
| Shared content | The extension sandbox's `HarnessShare/incoming` directory, then the selected Harness draft through authenticated local DSH routes |
| Project/session choices | The native Share window and the local DSH Host plugin |
| Loopback token | `HarnessShare/config.json` inside the extension sandbox, written with mode `0600` |
| Pending draft index | `HarnessShare/incoming/drafts.json`; includes draft text, title, source app, local incoming paths, filenames, and identifiers until the draft is completed or the user removes local data. A fresh random client identifier is generated for each desktop renderer load and is not persisted in sessionStorage |
| Completed attachment-action index | The same local file, but completed entries discard text, title, source app, and claim history; request/session/attachment identifiers, filenames, MIME type/size, and local incoming paths needed for Open/Finder remain. Entries are keyed by request ID, so repeated shares to one session can retain separate action indexes. Entries older than seven days are removed on maintenance or restart. This seven-day limit applies only to action metadata; incoming file bytes are not automatically deleted |
| Attachment action metadata | Harness browser local storage under `dsh.harness-share.files.v1`; includes session/request/attachment identifiers, shared filenames, and same-name display sequence numbers, but not the draft text or file bytes. Closing an action card removes that card's metadata entry only; it does not delete the real composer attachment or rename the file |
| Harness composer draft | Harness itself persists composer text in browser local storage under `dsh.conversation.<sessionId>`; this is DSH's own draft store, not a second Harness Share archive |

## What the package does not do

- No external network service, telemetry, analytics, advertising identifier, crash-reporting service, or remote logging.
- No background WeChat monitoring, message scraping, contact enumeration, or direct access to WeChat's private container.
- No automatic Agent prompt, automatic project inference, automatic session routing, or automatic memory write.
- No publisher, computer, account, or conversation information embedded in release metadata.
- No personal signing certificate or hardware/device fingerprint in the package.

## Verification limits

The release audit scans the actual archives and native binaries for accidental absolute home paths, the build user's name/home directory, raw bearer tokens, concrete session UUIDs, screenshots, and local debug captures. This reduces accidental disclosure but cannot prove that every possible secret is absent from every future modification. Review the audit report and source diff before publishing.

Users can delete local incoming files, the token, and retained draft indexes by removing the extension container's `HarnessShare` directory. To remove the separate attachment-action metadata, clear Harness's local storage or delete the `dsh.harness-share.files.v1` entry. Clear the composer or the corresponding `dsh.conversation.<sessionId>` entry to remove Harness's own persisted text draft. Existing Harness sessions and already uploaded attachments are managed by Harness and are not deleted by uninstalling this plugin.
