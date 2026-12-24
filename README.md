# Harness Share for macOS

Harness Share adds **Harness** to the macOS Share menu. It lets you explicitly share text, links, images, files, folders, or a WeChat-exported chat archive into an **unsent** DeepSeek Harness draft.

## What it does

- Reads the current Harness workspace projects and lets you choose a project.
- Lets you create a session or select an existing session in that project.
- Hides archived sessions from the picker and rejects direct imports to sessions archived after the picker loaded.
- Adds the shared content as a real composer attachment without sending a message or starting an Agent run.
- Supports repeated shares to the same session; each request is attached once and keeps its own Open/Finder action index.
- Leaves a new session untitled until you send your first message, so Harness names it from your own words instead of pinning the shared filename as the title.
- Opens the selected Harness session so you can add instructions and send it yourself.
- Keeps pending drafts private to the desktop client that claimed them; completed drafts are never replayed into another Harness window.
- Provides **Open** and **Finder** actions for a shared archive. Same-name action cards receive stable numeric labels, and each card has a close button that hides only that shortcut without removing the real composer attachment.
- Compresses folders as ZIP files. When WeChat supplies a temporary `shared.dat` descriptor, the extension immediately copies the referenced ZIP before WeChat removes it.

The plugin does not read WeChat history in the background, scrape apps, add a preset prompt, infer a project, move sessions automatically, or send your content to an external service.

## Platform support

- **macOS 12 or later**, on Apple Silicon and Intel Macs. The companion app is a universal binary.
- **Windows is not included in this release.** The DSH Host/Client code is portable, but the macOS Share Extension, Finder integration, sandbox container, and application packaging require a separate Windows implementation.
- DeepSeek Harness **0.2.2-rc.5 or later** is required.
- Draft hydration runs only in the DeepSeek Harness desktop application; ordinary browser tabs and remote browser sessions cannot claim or read pending shares.

## Package contents

- `dsh-harness-share-1.0.12.tgz`: the dependency-free DSH Host/Client bundle.
- `HarnessShare-native-macOS-1.0.12.zip`: the signed companion app containing the Share Extension.
- `HarnessShare-release-macOS-1.0.12.zip`: a convenience archive containing both artifacts and the release documentation.

The DSH bundle alone cannot register a macOS Share Extension. Both installation steps below are required.

**中文新手指南：** [在新 Mac 上安装 Harness Share（保姆级）](docs/INSTALL-MACOS-ZH-CN.md)

## Install

### 1. Install the DSH bundle

In DeepSeek Harness, open **Plugins → Install bundle** and select `dsh-harness-share-1.0.12.tgz`. Enable **Harness Share**.

No npm or pnpm install step and no package build scripts are required. The plugin has no third-party runtime dependencies.

### 2. Install the companion app

1. Extract `HarnessShare-native-macOS-1.0.12.zip`.
2. Move **Harness Share.app** to `/Applications`.
3. Open it once so macOS registers the extension.
4. In **System Settings → General → Login Items & Extensions → Sharing**, enable **Harness Share**. The Share menu displays **Harness**.

The app and extension use ad-hoc local signatures. They do not contain a Developer ID certificate, notarization ticket, personal certificate, or publisher identity. If your organization requires notarized distribution, sign and notarize the app with your own release identity before publishing.

### 3. Restart the source app if necessary

WeChat and other apps can cache the Share menu. If Harness does not appear immediately, fully quit and reopen the source app. After upgrading the DSH bundle, reload the Harness window so the new Client code is active.

## Use

1. In WeChat, Finder, Safari, or another app, choose the system **Share** action and select **Harness**.
2. Choose a Harness **project** and either **New session** or an existing session.
3. Click **Add to Harness conversation**.
4. Confirm that the attachment appears in the composer. Click the shared filename to open it or **Finder** to reveal it. Same-name action cards are labeled (1), (2), (3), and so on; the card's **×** button hides only that action card, not the composer attachment or the original filename.
5. Add your own instructions and send the draft manually.

A WeChat temporary export can expire quickly. If the extension reports that the temporary archive disappeared, share it again immediately. The plugin does not bypass macOS privacy permissions or read the WeChat container directly.

## Privacy and security

- Content is processed only after you explicitly invoke the system Share action.
- The native extension talks only to the DSH Host plugin on `127.0.0.1`, using a random per-installation bearer token.
- The token is stored with mode `0600`; incoming files are stored in the extension's sandbox container.
- The Host accepts only regular files inside that incoming directory and validates file indexes before Open/Finder actions.
- Browser clients receive attachment metadata and bytes through authenticated same-origin DSH routes, not raw native filesystem paths.
- Pending-draft recovery retains the selected content locally. Once completed, the Host discards draft text/title/source metadata and retains only request-specific Open/Finder action metadata, including local incoming paths, for up to seven days. Multiple shares to one session do not overwrite each other's action indexes. Expiration removes that metadata only; incoming file bytes remain until the user deletes local data.
- There is no telemetry, analytics, external upload, remote marketplace callback, or background chat collection.
- Disabling the plugin stops new imports. Removing it does not automatically delete previously created Harness sessions or attachments.

See [PRIVACY.md](PRIVACY.md) for the data-flow inventory.

## Configuration

| Key | Default | Meaning |
|---|---:|---|
| `port` | `0` | Loopback-only listener; `0` selects a free port |
| `cwd` | User's Desktop | Fallback directory for a new session without a selected workspace |
| `maxFileBytes` | `536870912` | Per-file size limit |
| `openAfterShare` | `true` | Focus Harness before and after preparing a draft |
| `readyTimeoutMs` | `15000` | How long the native extension waits for Client draft preparation |

## Verify on another Mac

Run the read-only checks after both installation steps:

```bash
bash scripts/verify-installation.sh
```

The script checks the app signature, universal architectures, App Sandbox entitlement, PlugInKit registration, DSH health endpoint, and project-list decoding. It prints counts and status only; it does not print project names, session titles, tokens, or shared content.

For two independent clean-profile installation and activation checks using the packed `.tgz`:

```bash
bash scripts/verify-fresh-profiles.sh
```

For an opt-in end-to-end check that creates one unsent test draft:

```bash
bash scripts/verify-installation.sh --smoke
```

Inspect the draft in Harness, confirm that no Agent run starts, then remove the test session. Repeat on each supported Mac architecture and macOS version before publishing. A clean-room test on one computer is not evidence that another computer has passed.

## Build and test from source

Only source builds require macOS Command Line Tools with Swift. Normal installation uses the prebuilt app.

```bash
node --test test/*.test.js test/*.test.cjs
bash native/build.sh
bash scripts/audit-public.sh
bash scripts/package.sh
bash scripts/verify-fresh-profiles.sh
```

The build produces a universal app, verifies its signature and App Sandbox entitlement, and can optionally install it with `bash native/build.sh --install`.

## Uninstall

1. Disable or remove **Harness Share** in the DSH plugin manager.
2. Disable Harness in macOS Sharing extensions.
3. Move `/Applications/Harness Share.app` to the Trash.
4. Optionally remove the extension container's `HarnessShare` directory to delete its local token and incoming shared files.

## License

MIT. See [LICENSE](LICENSE). This is a community plugin and is not represented as an official Moonshot AI or DeepSeek release.
