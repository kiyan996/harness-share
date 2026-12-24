# Release validation record

## Scope

Release candidate: Harness Share 1.0.12 for macOS 12 or later. Windows is intentionally excluded.

## Repair candidate — 2026-12-25, version 1.0.12, DSH 0.4.0-alpha.1

Independent review of 1.0.11 found two release blockers: different attachments could collide on one exported path, and the new original-URL path could read a security-scoped `.dat` descriptor before authorization. Version 1.0.12 isolates every export by attachment index, rejects symlinked export directories and `.` / `..` names, tests natural-number and long-prefix collisions, and acquires / releases the security scope inside descriptor resolution. The provider fixture now covers both original ZIP names and `.dat → referenced ZIP` through `loadObject`.

- **PASS** — all 26 Host/Client/native-contract/evidence-utility tests passed from the source tree. The Host action regression covers `a.zip`, duplicate `a.zip`, natural `a（2）.zip`, same-prefix long names, 200-character names, dot names, distinct bytes for every export, and symlink rejection.
- **PASS** — `swiftc -typecheck` passed. Native fixtures include `ORIGINAL_FILE_URL_OBJECT_PASS` and `LOAD_OBJECT_DAT_DESCRIPTOR_PASS` in addition to the original-name, near-`NAME_MAX`, dotted-directory and target-compatibility checks.
- **PASS** — the universal `arm64 + x86_64` app and extension rebuilt from source. Both native plists report 1.0.12 with bundle build 18. Signing, App Sandbox entitlement, native/full ZIP integrity, and the public-privacy audit passed. `codesign --verify --deep --strict` passed after extraction in a controlled `/tmp` directory.
- **PASS** — the exact public `.tgz` was extracted into an empty directory and all 17 Host/Client/native-contract tests passed without dependencies. The native fixtures again passed, including `ORIGINAL_FILE_URL_OBJECT_PASS` and `LOAD_OBJECT_DAT_DESCRIPTOR_PASS`.
- **PASS, twice** — two independent fresh DSH 0.4.0-alpha.1 profiles installed the exact `.tgz`; each returned health `version=1.0.12`, `mode=draft`, target `version=1`, and passed the target-schema assertion.
- **PENDING** — current-machine installation and final independent rereview.
- **ACCEPTED NOT RUN** — under the user's scoped-release instruction, clean install, noReplay, VoiceOver and environment-limited checks do not block publication. No new non-build-machine UI result is claimed.

## Withdrawn candidate — 2026-12-25, version 1.0.11, DSH 0.4.0-alpha.1

The 1.0.10 non-build-machine report passed reinstall, dual-end health, no-auto-send, archive handling, repeated sharing, card dismissal and keyboard focus, but failed `sameNameSequence` and `attachmentActions`. A real `NSItemProvider` probe confirmed that `loadObject(ofClass: NSURL.self)` returns the original file URL while file representations can use a generated archive name. The extension now prefers that original URL; Host Open/Finder actions materialize a separate copy with the original display name and `.zip` extension instead of opening the extensionless internal staging path.

- **PASS** — all 26 Host/Client/native-contract/evidence-utility tests passed from the source tree. The Host action test covers exact original names, duplicate-name suffixes, long-name bounds, exported bytes and preservation of the internal source.
- **PASS** — `swiftc -typecheck` passed. Native fixtures passed `SHARED_DAT_ZIP_COPY_PASS`, `ORIGINAL_DISPLAY_NAME_PASS`, `NEAR_NAME_MAX_SOURCE_PASS`, `DOTTED_DIRECTORY_NAME_PASS`, `TARGETS_MISSING_PATH_DECODE_PASS`, `TARGETS_COMPAT_DECODE_PASS`, and the new `ORIGINAL_FILE_URL_OBJECT_PASS` using a real `NSItemProvider`.
- **PASS** — the universal `arm64 + x86_64` app and extension rebuilt from source. Both native plists report 1.0.11 with bundle build 17. Signing, App Sandbox entitlement, native/full ZIP integrity, and the public-privacy audit passed. `codesign --verify --deep --strict` passed after extraction in a controlled `/tmp` directory.
- **PASS** — the exact public `.tgz` was extracted into an empty directory and all 17 Host/Client/native-contract tests passed without dependencies. The native fixtures again passed, including `ORIGINAL_FILE_URL_OBJECT_PASS`.
- **PASS, twice** — two independent fresh DSH 0.4.0-alpha.1 profiles installed the exact `.tgz`; each returned health `version=1.0.11`, `mode=draft`, target `version=1`, and passed the target-schema assertion.
- **PENDING** — current-machine installation and final independent rereview.
- **ACCEPTED NOT RUN** — under the user's 2026-12-25 scoped-release instruction, clean install, noReplay, VoiceOver and environment-limited checks no longer block publication. No new 1.0.11 non-build-machine UI result is claimed; the 1.0.10 core PASS results are retained only as prior evidence.

## Superseded candidate — 2026-12-24, version 1.0.10, DSH 0.4.0-alpha.1

- **PASS** — all 25 source tests, universal build, exact archive tests, two fresh profiles, current-machine installation, dual-end health and final independent read-only review passed.
- **PASS, non-build machine** — reinstall, dual-end health, smoke, no-auto-send, archive handling, repeated sharing, card dismissal and keyboard focus passed in the returned 1.0.10 report.
- **FAIL, non-build machine** — distinct source names both became `Zip归档.zip`; Open launched TextEdit and Finder revealed an extensionless `1-attachment`. This candidate was replaced by 1.0.11 before publication.
- **ACCEPTED NOT RUN** — clean install, noReplay, VoiceOver and environment-limited checks are not claimed as passes.

## Withdrawn candidate — 2026-12-24, version 1.0.9, DSH 0.4.0-alpha.1

The 1.0.8 candidate was withdrawn before delivery after independent review found the non-declared `input.shell()` dependency and near-`NAME_MAX` / dotted-directory cases. Version 1.0.9 moved both attachment creation and Composer focus to `SessionReference.binding.ctx → input.for()`, used short generic staging names, and preserved dotted directory names.

- **PASS** — all 24 source tests, Swift typecheck, native fixtures, universal build, exact public archive tests, two fresh profiles, current-machine installation and Host/Client health checks passed.
- **PASS** — final independent read-only review found no new deterministic build-machine blocker and verified the archive/hash/version/privacy chain. It did not run the real UI and was not a publication approval.
- **WITHDRAWN** — do not distribute the 1.0.9 test kit. Final review recommended direct `SessionInput` methods, failure-path draft cleanup and fuller reference mocks; the candidate was replaced by 1.0.10 before delivery.
- **NOT RUN** — every non-build-machine real-UI check. The publication gate remains closed.

## Withdrawn candidate — 2026-12-24, version 1.0.8, DSH 0.4.0-alpha.1

The second 1.0.7 non-build-machine report passed the zero-input, Return-probe, and explicit-Add sequence, but failed `sameNameSequence` and `keyboardFocus`. This candidate separates the original provider display name from the indexed staging URL, preserves long names, and calls the public `SessionInput.focus()` method on the conversation input shell rather than a nonexistent `actions.focus()` method.

- **PASS** — all 24 Host/Client/native-contract/evidence-utility tests passed from the source tree. The Client mock now exposes `focus()` on the input shell, matching the current DSH public contract; the native contract covers all five direct provider file paths.
- **PASS** — `swiftc -typecheck` passed. Native fixtures passed `SHARED_DAT_ZIP_COPY_PASS`, `ORIGINAL_DISPLAY_NAME_PASS`, `TARGETS_MISSING_PATH_DECODE_PASS`, and `TARGETS_COMPAT_DECODE_PASS`, including a 200-character display name and an independent indexed staging URL.
- **PASS** — the universal `arm64 + x86_64` app and extension rebuilt from source. Both native plists report 1.0.8 with bundle build 14. Signing, App Sandbox entitlement, native/full ZIP integrity, and the public-privacy audit passed. `codesign --verify --deep --strict` passed after extraction in a controlled `/tmp` directory; extracting the same ZIP under the Desktop injected File Provider metadata and was not treated as a product-signature failure.
- **PASS** — the exact public `.tgz` was extracted into an empty directory and all 15 Host/Client/native-contract tests passed without dependencies. The native fixtures again passed, including `ORIGINAL_DISPLAY_NAME_PASS`.
- **PASS, twice** — two independent fresh DSH 0.4.0-alpha.1 profiles installed the exact `.tgz`; each returned health `version=1.0.8`, `mode=draft`, target `version=1`, and passed the target-schema assertion.
- **PENDING** — current-machine installation and final independent rereview.
- **WITHDRAWN** — do not distribute the 1.0.8 test kit. Independent source review identified the non-declared `input.shell()` dependency and uncovered near-`NAME_MAX` and dotted-directory cases; the candidate was replaced by 1.0.9 before the kit was delivered. Its archive-consistency review does not constitute a release pass.
- **NOT RUN** — non-build-machine verification of original duplicate/long filenames, complete tooltip/accessibility names, adjacent-card focus, final Composer focus, and every previously unrun clean/WeChat/reload/archive check. The publication gate remains closed.

## Superseded candidate — 2026-12-24, version 1.0.7, DSH 0.4.0-alpha.1

Two non-build-machine evidence bundles did not pass the publication gate. The second, stronger timeline reports that the native extension remained at **Add to Harness conversation**, yet a new session subsequently contained a user ZIP message and an Agent reply. The source tree has no automatic `submit` call; the only native `ShareBridge.send` call is inside `startShare`. This candidate therefore removes the button's Return key equivalent as a low-risk defensive measure and adds minimal NSLog instrumentation. Return remains a candidate trigger, not a proven root cause.

- **PASS** — all 14 dependency-free Host/Client/native-contract tests passed from the source tree. The native contract requires exactly one `ShareBridge.send` call inside `startShare`, no Return default binding, no view-appearance submission, and exactly two privacy-limited log statements.
- **PASS** — `swiftc -typecheck` passed for the extension sources. The diagnostic logs contain only `viewDidLoad` and `startShare eventType=<number>`; NSLog supplies the timestamp. No file content, path, token, session ID, or shared filename is logged.
- **PASS** — the universal `arm64 + x86_64` app and extension rebuilt from source. Both native plists report 1.0.7 with bundle build 13. Signing, `codesign --verify --deep --strict`, App Sandbox entitlement, native ZIP integrity, and the public-privacy audit passed.
- **PASS** — the exact public `.tgz` was extracted into an empty directory and all 14 tests passed without dependencies. Native fixtures passed `SHARED_DAT_ZIP_COPY_PASS`, `TARGETS_MISSING_PATH_DECODE_PASS`, and `TARGETS_COMPAT_DECODE_PASS`. The three release SHA-256 values were checked after packaging.
- **PASS, twice** — two independent fresh DSH 0.4.0-alpha.1 profiles installed the exact `.tgz`; each returned health `version=1.0.7`, `mode=draft`, target `version=1`, and passed the target-schema assertion.
- **PASS** — all 9 real-machine evidence utility tests passed, including required native-log rejection, stale-PASS downgrade, and inner-archive hash verification.
- **PASS** — current-machine installation and final independent rereview completed after the initial sealed candidate checks; these did not replace real-UI verification.
- **REJECTED AS FINAL** — a later non-build-machine run passed the full no-auto-send sequence, but `sameNameSequence` and `keyboardFocus` failed and clean-install, WeChat, reload, and archive checks remained unrun. Version 1.0.9 supersedes this candidate; do not publish 1.0.7.

## Rejected candidate — 2026-12-24, version 1.0.6, DSH 0.3.0-rc.5 / 0.4.0-alpha.1

- **REJECTED** — do not publish 1.0.6. The returned non-build-machine reports record `finderReinstall=FAIL` and `noAutoSend=FAIL`, with many other required checks `NOT_RUN`. The automatic installation and smoke checks that passed do not override those real-UI failures.

## Candidate checks — 2026-12-24, version 1.0.6, DSH 0.4.0-alpha.1

This UI patch adds an accessible close button to each custom Share action card and stable per-name sequence labels for duplicate filenames. Closing a card only removes its local shortcut metadata; it does not release the native composer attachment, rename the file, call the Host, or submit the draft. The user's current-machine screenshot now shows the second native ZIP card inside the composer, so the earlier display concern is not treated as a reproduced 1.0.5 Client failure.

- **PASS** — all 13 dependency-free Host/Client tests passed from the source tree. The interaction regression covers same-name labels (1), (2), and (3), stable numbering after dismissing an earlier card, a third same-name share, hiding the action area after all cards are dismissed, and no native attachment release or automatic submission.
- **PASS** — follow-up review hardening keeps the sequence as a separate non-shrinking suffix, includes the numbered display name in Open/Finder titles and accessible labels, gives Close a 24×24 CSS-pixel target and focus outline, moves focus to the adjacent card or the public Composer `focus()` action, and isolates status by action key. Regression assertions cover these behaviors.
- **PASS** — the user supplied a current-machine screenshot showing the second native ZIP card in the composer. This is evidence for that rendered state only; it is not a claim about every restart, stale-session, or non-build-machine scenario.
- **PASS** — the universal `arm64 + x86_64` app and extension rebuilt from source. Signing and `codesign --verify --deep --strict` run in a controlled temporary directory before the app is copied back to `dist`, avoiding Finder/File Provider metadata injection on the Desktop. The exact native ZIP passed signature, sandbox, version, and public-privacy checks after extraction.
- **PASS** — the exact public `.tgz` was extracted into an empty directory and all 13 Host/Client tests passed without dependencies. Both native plists report 1.0.6; the full ZIP integrity check and all three SHA-256 checks passed.
- **PASS, twice** — two independent fresh DSH profiles installed the exact `.tgz`; each returned health `version=1.0.6`, `mode=draft`, target `version=1`, and passed the target-schema assertion.
- **PASS** — the current machine's Host and native app are installed at 1.0.6. `DSH_HOST_HEALTH_PASS`, `INSTALLATION_VERIFICATION_PASS`, installed-app signature/version checks, and PlugInKit registration passed. `PUBLIC_PRIVACY_AUDIT_PASS` covers 43 DSH bundle entries and 19 native entries.
- **PASS** — final independent rereview found no deterministic compatibility, interaction, or privacy blocker in the follow-up accessibility and status-isolation changes. The remaining items are limited to real visual, keyboard, VoiceOver, and reload checks.
- **NOT RUN** — real visual/keyboard verification of the new close buttons and labels still requires the running desktop UI. No non-build-machine clean install/reinstall or real WeChat/Finder Share UI test has been performed for 1.0.6. Intel execution also remains unverified on Intel hardware. The publication gate remains closed.

## Superseded candidate — 2026-12-24, version 1.0.5, DSH 0.4.0-alpha.1

- **SUPERSEDED** — do not publish 1.0.5 as the final release; 1.0.6 replaces it with the requested action-card controls. The underlying repeated-share flow remains covered by the tests below.

This patch hides archived sessions using the public `workspaceRegistry.archivedSessionIds` collection and rejects direct imports to an archived session. It also scopes hydration, completion waits, completion cleanup, and retained attachment-action indexes by request ID, so a second share to the same session is not suppressed by the first share's completed state. A different request cannot overwrite an existing pending draft for that session. Same-request retries are idempotent: they preserve the original pending object and claim, and a completed request returns ready without recreating pending state. The import commit rechecks request state after asynchronous file/session work so concurrent different requests cannot both publish.

- **PASS** — all 13 dependency-free Host/Client tests passed from the source tree.
- **PASS** — the target-catalog regression returns only the active session when active and archived sessions share a workspace; direct archived imports return 400 without creating pending state, and a conflicting second pending request returns 409 without overwriting the first.
- **PASS** — the Client regression performs two real draft-creation/attachment/open/complete sequences for different request IDs in one session. Three consecutive completion failures, including the request-ID-bearing reconcile entry, are followed by a successful confirmation without creating or attaching the second ZIP again; separate Open/Finder request credentials are preserved.
- **PASS** — the Host regression proves that request 1's completed state does not release request 2's wait, both request-scoped attachment indexes survive, each ZIP is read with its own credential, and a wrong credential is rejected.
- **PASS** — same-request retries preserve the original pending object, text, and claim; completed retries do not recreate pending. A barrier-controlled concurrent test leaves request 1 pending and rejects request 2 with 409 instead of allowing the later write to win.
- **PASS** — independent compatibility and privacy reviews found no remaining source-level blocker for these fixes. Reviewers specifically verified the three-failure completion retry, same-request idempotency, the post-await atomic conflict recheck, and the seven-day per-request metadata disclosure.
- **PASS** — the universal `arm64 + x86_64` app and extension rebuilt from source. The exact native ZIP was unpacked outside the Finder/File Provider-managed working directory and passed `codesign --verify --deep --strict`, App Sandbox entitlement, version, and native fixture checks. The working `dist` directory is not a release deliverable.
- **PASS** — the exact public `.tgz` was extracted into an empty directory and all 13 Host/Client tests passed without dependencies. Native fixtures passed `SHARED_DAT_ZIP_COPY_PASS`, `TARGETS_MISSING_PATH_DECODE_PASS`, `TARGETS_COMPAT_DECODE_PASS`, and `LIVE_TARGETS_DECODE_PASS workspaces=9`. The full ZIP integrity check and all three SHA-256 checks passed.
- **PASS, twice** — two independent fresh DSH profiles installed the exact `.tgz`; each returned health `version=1.0.5`, `mode=draft`, target `version=1`, and passed the target-schema assertion.
- **PASS** — the current machine's same-version Host was removed and reinstalled from the exact 1.0.5 `.tgz` to avoid retaining stale files, and the native app was reinstalled. `DSH_HOST_HEALTH_PASS`, `INSTALLATION_VERIFICATION_PASS`, and the real nine-workspace decode passed after installation. `PUBLIC_PRIVACY_AUDIT_PASS` covers 43 DSH bundle entries and 19 native entries.
- **NOT RUN** — no non-build-machine clean install/reinstall or real WeChat/Finder Share UI test has been performed for 1.0.5. Intel execution also remains unverified on Intel hardware. The publication gate remains closed.

## Rejected candidate — 2026-12-24, version 1.0.4, DSH 0.4.0-alpha.1

- **REJECTED** — do not publish 1.0.4. Real use found that archived sessions remained visible and a second attachment share to an existing session did not enter the composer. Source review confirmed that the picker did not filter `archivedSessionIds`, while Client hydration and Host completion state were incorrectly deduplicated by session ID.

This compatibility patch fixes project-catalog decoding when the current DSH workspace registry omits `workspace.path`. The Host now always emits a string `path` (empty when unavailable) for older native clients, while the new native decoder tolerates a missing `path` or `sessions` field from an older Host. The field is display-only; project selection continues to use the workspace ID.

- **PASS** — all 10 dependency-free Host/Client tests passed from the source tree, including a serialized target-catalog regression proving that an omitted runtime path becomes an explicit empty string.
- **PASS** — the native fixture suite passed `TARGETS_MISSING_PATH_DECODE_PASS` and `TARGETS_COMPAT_DECODE_PASS`. Before the fix, the real build-machine response produced `LIVE_TARGETS_DECODE_FAIL`; after the decoder fix, the same running 1.0.0 Host response produced `LIVE_TARGETS_DECODE_PASS workspaces=9`. No project or session titles were included in the diagnostic output.
- **PASS** — the universal `arm64 + x86_64` app and extension rebuilt from source; both 1.0.4 plists, ad-hoc signatures, and the Share Extension App Sandbox entitlement validated.
- **PASS** — the exact public archives contain 43 DSH bundle entries and 19 native entries. `PUBLIC_PRIVACY_AUDIT_PASS` covers native source/binaries and rejects build-user paths, raw bearer tokens, concrete session UUIDs, screenshots, private captures, macOS metadata, and `node_modules`.
- **PASS** — the exact `.tgz` was extracted into an empty directory and all 10 Host/Client tests passed without dependencies. The extracted native sources also passed the missing-path fixture and real nine-workspace decode. The full ZIP integrity check and all three SHA-256 checks passed.
- **PASS, twice** — two independent fresh DSH profiles installed the exact `.tgz`; each returned health `version=1.0.4`, `mode=draft`, target `version=1`, and passed the target-schema assertion. Both fresh profiles had `workspaceCount=0`, so the non-empty/missing-path case is specifically covered by the unit regression and the real nine-workspace decode rather than inferred from an empty list.
- **NOT RUN** — no non-build-machine clean install/reinstall or real WeChat/Finder Share UI test has been performed for 1.0.4. Intel execution also remains unverified on Intel hardware. The publication gate remains closed.

## Rejected candidate — 2026-12-24, version 1.0.3, DSH 0.4.0-alpha.1

- **REJECTED** — do not publish 1.0.3. Its native `ShareTargetWorkspace` requires `path`, but the actual DSH 0.4.0-alpha.1 target response omitted that field for every workspace. The installed build-machine Host/App were both 1.0.0; archive-source hashes confirmed that the 1.0.3 candidate contained the same defect.

This security patch authenticates `/health`, confines pending drafts and completion cleanup to their claiming desktop client, prevents completed-draft replay, discards completed text/title/source metadata, expires attachment-action records after seven days, and forces attachment downloads with restrictive response headers. It also verifies the current `api-session/added` `{ sessionId }` payload, rejects completion when the composer refuses attachment IDs, renews a claim every 20 seconds during long hydration, generates a fresh client ID per renderer to isolate duplicated tabs, and disables the Client in ordinary or remote browser pages.

Residual concurrency boundary: the Host lease and Client heartbeat cannot make the final renderer-side UI mutation and Host completion one atomic transaction. The Client checks claim ownership immediately before draft creation and completion; a very short check-to-mutation fencing window remains and is not described as an atomic guarantee.

- **PASS** — all 9 dependency-free tests passed from the source tree and again from an extracted release `.tgz`, including authenticated native health, Open/Finder button callbacks with the shared renderer client ID, pending file-action authorization, completion authorization, refused composer attachment cleanup, real `claimedAt` lease expiry/takeover, >60-second claim renewal, duplicated-tab client IDs, disposal fencing, and ordinary/remote browser isolation.
- **PASS** — the universal `arm64 + x86_64` app and extension rebuilt from source after the native health-authentication fix; both plists, ad-hoc signatures, and the Share Extension App Sandbox entitlement validated.
- **PASS** — the regenerated public archives contain 43 DSH bundle entries and 19 native entries. `PUBLIC_PRIVACY_AUDIT_PASS` covers the exact candidates, including native source/binaries; no build-user path, raw bearer token, concrete session UUID, screenshot, private capture, macOS metadata, or `node_modules` was detected.
- **PASS, twice** — two independent fresh DSH profiles installed the exact `.tgz`; each returned health `version=1.0.3`, `mode=draft`, and project catalog `version=1`. The full ZIP integrity check and all three SHA-256 calculations completed.
- **NOT RUN** — no non-build-machine clean install/reinstall or real WeChat/Finder Share UI test has been performed for 1.0.3. Intel execution also remains unverified on Intel hardware. The publication gate remains closed.

## Build-machine results — 2026-12-24, version 1.0.2, DSH 0.4.0-alpha.1

- **PASS** — all 4 dependency-free Host/Client tests passed.
- **PASS** — the universal `arm64 + x86_64` app and extension rebuilt successfully. The build and packaging scripts now explicitly remove `com.apple.FinderInfo`, resource-fork, and File Provider metadata that `xattr -cr` can leave behind and that codesign rejects.
- **PASS** — the exact public archives contain 41 DSH bundle entries and 19 native entries. The audit now rejects `.DS_Store`, `.AppleDouble`, and AppleDouble `._*` files as well as build-user paths, usernames, raw bearer tokens, concrete session UUIDs, screenshots, private captures, and `node_modules`.
- **PASS** — all three SHA-256 checks passed. Two independent fresh DSH profiles installed the exact `.tgz`; each activated the Host and returned health `version=1.0.2`, `mode=draft`, plus project catalog `version=1`.
- **PASS** — Host success logs no longer include destination session IDs or user-authored session titles. The privacy notice now describes pending/completed draft-index retention and the Client's localStorage file-action metadata separately.
- **NOT RUN** — no real desktop crash or manual WeChat/Finder Share UI test was performed. These build-machine checks do not satisfy the other-computer publication gate below; Intel execution also remains unverified on Intel hardware.

## Local checks required before packaging

1. Run the dependency-free Host/Client tests.
2. Build Apple Silicon and Intel binaries and inspect them with `lipo`.
3. Verify the app signature and Share Extension App Sandbox entitlement.
4. Register the extension with PlugInKit and confirm text/file Share services.
5. Decode the real project catalog using the native Swift decoder.
6. Create an unsent draft and verify that the composer receives the attachment without an Agent turn.
7. Audit the exact release archives for personal data and local-only artifacts.
8. Extract the packed DSH bundle into an empty directory and rerun the tests without `node_modules`.
9. Remove and reinstall the packed bundle twice in a test profile, confirming health after each installation.

## Build-machine results — 2026-12-07, version 1.0.2

This recovery patch changes the session-scoped pending-draft route so a completed draft is hidden from a client already recorded in `completedBy`. Another desktop client can still hydrate it once. The added regression test covers same-client reload filtering, second-client hydration, missing sessions, and list visibility.

These results do not count as other-computer verification or prove that unrelated DSH/native crashes are resolved.

- **PASS** — dependency-free Host/Client tests: 4 tests, including the new completed-draft crash/reload recovery regression.
- **PASS** — universal `arm64 + x86_64` app and extension rebuilt from source; native plist, DSH package, and health-contract versions aligned at 1.0.2; ad-hoc signature and Share Extension App Sandbox entitlement verified.
- **PASS** — public archive audit: 42 DSH bundle entries and 19 native entries; no build-user path, raw token, concrete session UUID, screenshot, private capture, or `node_modules` detected.
- **PASS** — the full 1.0.2 release archive was extracted separately; its internal SHA-256 checks passed for both artifacts, followed by dependency-free Host/Client tests, Chinese guide presence/version checks, and `INSTALLATION_VERIFICATION_PASS`.
- **PASS, twice** — two independent fresh DSH web profiles installed the exact 1.0.2 `.tgz`; each activated the Host and returned health `version=1.0.2`, `mode=draft`, plus project catalog `version=1`.
- **NOT RUN** — no real crash was induced in the desktop GUI, and no manual WeChat/Finder Share UI run was performed for this patch. Validation is limited to the regression simulation, isolated activation, packaged structure, and native signature checks.
- **NOT HARDWARE-VERIFIED** — Intel execution still requires a real Intel Mac.

## Build-machine results — 2026-12-07, version 1.0.1

This patch changes the Client module id from the development package name to `dsh-harness-share`, updates the corresponding test expectation, and makes package/health/install verification derive the version from the bundle instead of independently hard-coded release numbers.

These results do not count as other-computer verification.

- **PASS** — dependency-free Host/Client tests: 3 tests, including the published Client module id and DSH standard-schema Config contract.
- **PASS** — universal `arm64 + x86_64` app and extension rebuilt from source; native plist, DSH package, and health-contract versions aligned at 1.0.1; ad-hoc signature and Share Extension App Sandbox entitlement verified.
- **PASS** — public archive audit: 42 DSH bundle entries and 19 native entries; no build-user path, raw token, concrete session UUID, screenshot, private capture, or `node_modules` detected.
- **PASS** — the full release archive was extracted separately; its internal SHA-256 checks passed for both the DSH bundle and native app archive, followed by dependency-free Host/Client tests and `INSTALLATION_VERIFICATION_PASS`.
- **PASS, twice** — two independent fresh DSH web profiles installed the exact 1.0.1 `.tgz`; each activated the Host and returned health `version=1.0.1`, `mode=draft`, plus project catalog `version=1`.
- **NOT RUN** — the existing desktop profile's installed 1.0.0 instance was not used as 1.0.1 live-health evidence; the 1.0.1 package was validated in fresh profiles instead.
- **NOT HARDWARE-VERIFIED** — Intel execution and manual WeChat/Finder Share UI for this 1.0.1 build still require real-machine checks.

## Build-machine results — 2026-12-06, version 1.0.0

These results do not count as other-computer verification.

- **PASS** — dependency-free Host/Client tests: 3 tests, including the DSH standard-schema Config contract.
- **PASS** — universal `arm64 + x86_64` app and extension; ad-hoc signature and Share Extension App Sandbox entitlement verified.
- **PASS** — packaged native app installed, and PlugInKit reported `dev.harness-share.macos.share-extension(1.0.0)`.
- **PASS** — public archive audit: 38 DSH bundle entries and 19 native entries; no build-user path, raw token, concrete session UUID, screenshot, private capture, or `node_modules` detected.
- **PASS** — exact release archives extracted into a clean directory; Host/Client tests passed without `node_modules`.
- **PASS, twice** — two independent fresh DSH web profiles installed the exact `.tgz`; each activated the Host and returned health `version=1.0.0`, `mode=draft`, plus project catalog `version=1`.
- **RESTART REQUIRED on the existing desktop profile** — two remove/install cycles completed package installation, but switching from the development directory to the release package requires a DSH restart. Fresh-profile activation above passed; the existing profile must not be described as live-verified before that restart.
- **NOT HARDWARE-VERIFIED** — Intel execution and the release build's manual WeChat/Finder UI flow still require the corresponding real-machine checks.

## Other-computer matrix — must be filled by actual testers

Do not mark a row passed from inference, screenshots from another machine, or a successful local build.

| Machine identifier supplied by tester | macOS version | Architecture | DSH version | Clean install | Reinstall | WeChat ZIP draft | Finder file draft | Tester/date |
|---|---|---|---|---|---|---|---|---|
| Pending | Pending | Apple Silicon | Pending | Not run | Not run | Not run | Not run | Pending |
| Pending | Pending | Intel | Pending | Not run | Not run | Not run | Not run | Pending |
| Pending | Pending | Apple Silicon | Pending | Not run | Not run | Not run | Not run | Pending |

On each machine, run:

```bash
bash scripts/verify-installation.sh
bash scripts/verify-installation.sh --smoke
```

The second command creates one unsent test draft. Verify the destination project/session, attachment card, Open/Finder actions, and absence of an automatic Agent response. Remove the test session afterward.

## Publication gate

Publish only after the privacy audit passes and at least one real Apple Silicon Mac other than the build machine passes clean install and reinstall. Intel support must remain “built but not hardware-verified” until a real Intel Mac passes; do not claim otherwise.
