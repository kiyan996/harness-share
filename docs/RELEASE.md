# Publishing checklist

1. Keep the package name `dsh-harness-share` and the Cordis plugin id `harness-share` unchanged between compatible upgrades.
2. Increment the DSH package version and both native `CFBundleShortVersionString` values together; increment native `CFBundleVersion` as well.
3. Rebuild the universal app from source. Do not reuse a manually re-signed app from a previous build.
4. Run `bash scripts/audit-public.sh` and inspect its archive file lists.
5. Confirm that no author, home path, email, repository username, personal certificate, session export, screenshot, token, or test project name was added.
6. Run the isolated package tests, then run `bash scripts/verify-fresh-profiles.sh` to install and activate the exact `.tgz` in two independent fresh DSH profiles.
7. Complete the real-machine matrix in `VALIDATION.md`; leave unverified cells explicitly pending.
8. Add the publisher's own repository URL and publisher metadata only after the publisher decides what public identity to use. Do not infer it from the build computer.
9. If distributing outside an organization, obtain a Developer ID signature and notarization, or clearly disclose the ad-hoc signature limitation.
10. Publish the macOS artifacts only. Do not label the package cross-platform until a separate Windows Share implementation has been written and tested.

No publication or external upload is performed by the build, audit, test, or packaging scripts.
