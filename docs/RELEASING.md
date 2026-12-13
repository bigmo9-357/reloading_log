# Releasing

`node scripts/check-release.js` fails the build if a `[YOUR ...]` placeholder is ever left in the legal files, if the two `version` fields differ, or if `CHANGELOG.md` has no entry for the version.

1. Bump `version` in `package.json` and `desktop/package.json` (keep them equal).
2. Run the tests: `node --test "test/**/*.test.js"`.
3. Commit, then tag and push: `git tag v2.3.1 && git push --tags`. Or, without a terminal: on GitHub choose **Releases, Draft a new release**, type the new tag (for example `v2.4.0`) with target `main`, paste the CHANGELOG entry as the notes, and publish. If the build does not start by itself, open **Actions, release, Run workflow**, keep the branch as `main`, and type the release's tag in the **tag** box. That attaches the installer to the existing release. (Choosing the tag in the branch box instead only builds; nothing is attached. Use a tag that starts with `v`.)
4. The `release` workflow builds `ReloadLog-Setup-<version>.exe` on Windows and attaches it, with a SHA-256 checksum file, to the GitHub Release.

You can also build by hand on a Windows PC: `cd desktop && npm install && npm run dist:win`.

## Not done yet
- **Code signing.** Add repository secrets `WIN_CSC_LINK` (the certificate, base64 or a URL) and `WIN_CSC_KEY_PASSWORD`. The installer config currently sets `signAndEditExecutable: false`; remove that line when a certificate is available. Until then Windows SmartScreen warns on install.
- **Auto-update.** Needs a place to host releases and `electron-updater`; not added.
- **Browser tests in CI.** The workflow runs the unit and server tests only. The Playwright tests run locally.
