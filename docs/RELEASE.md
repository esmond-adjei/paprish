# Releasing the desktop app

## Build on your computer

```sh
make desktop-package
```

It builds the installers for your OS and CPU into `apps/desktop/release/`: an AppImage and a `.deb` on Linux, a `.dmg` and `.zip` on macOS, an `.exe` installer on Windows. It needs `uv`, `pnpm` and the network; the Python runtime and Electron downloads are kept in `apps/desktop/.cache` and `~/.cache/electron` for the next build.

| Option                                                    | Use                                                          |
| --------------------------------------------------------- | ------------------------------------------------------------ |
| `pnpm --filter @paprish/desktop package --keep-python`    | Reuse the last bundled Python when only the UI changed       |
| `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/` | Faster Electron downloads where GitHub is slow; not in CI    |
| `PAPRISH_VERSION=1.2.3`                                   | Version to build; the default is `apps/desktop/package.json` |
| `PAPRISH_NO_UPDATES=1` (when running the app)             | Don't check for updates                                      |

On Linux the desktop entry id is `paprish` (`paprish.desktop`), and the window's app id and `WM_CLASS` are `paprish`, so a pinned dock icon and the open window are one entry. Only the `.deb` installs that entry. An AppImage installs nothing, so its dock pin doesn't last; point Linux users who want to pin the app to the `.deb`, or to AppImageLauncher. On Windows the app id is `app.paprish.desktop`, the same as the installer's shortcut, so a pinned taskbar icon and the open window are one button.

The bundled Python's archive is checked against the sha256 pinned in `apps/desktop/scripts/package.ts`, and its packages against the hashes in `uv.lock`. When you change `PYTHON` there, update the pinned sums from that release's `SHA256SUMS`.

## Cut a release

1. Set `version` in `apps/desktop/package.json`, commit, and push.
2. `git tag v1.2.3 && git push origin v1.2.3`.
3. The **Desktop** workflow builds Linux, macOS (Apple silicon only: `onnxruntime` has no Intel Mac build) and Windows, then puts every installer and the `latest*.yml` update files on a draft GitHub Release.
4. Check the draft and publish it. Installed apps find the update on their next start (see [Updates](#updates)).

Run the workflow by hand (**Actions > Desktop > Run workflow**) to get installers as build artifacts without a release.

## Website

https://paprish.esmondadjei.com is `apps/site`: a static page and the installers, served by nginx on the VPS behind Coolify's proxy.

`make site-deploy` builds it and publishes it. The page offers the installers of the latest published GitHub release, and a system with none is shown as not ready yet. The server fetches the installers from GitHub, checks them against the release's checksums, and only then does the page change. Run it after publishing a release, and after any change to the site.

`make site` only builds it, into `apps/site/dist`.

## Signing

Builds work unsigned. Each OS turns on signing when its secrets exist in the repository settings.

| OS      | Secrets (or variables)                                                                                                                                           | Effect                            |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| macOS   | `CSC_LINK` (base64 .p12 of a Developer ID Application certificate), `CSC_KEY_PASSWORD`                                                                           | Signed with hardened runtime      |
| macOS   | `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`                                                                                                       | Notarized                         |
| Windows | `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`; variables `AZURE_SIGN_ENDPOINT`, `AZURE_SIGN_ACCOUNT`, `AZURE_SIGN_PROFILE`, `AZURE_SIGN_PUBLISHER` | Signed with Azure Trusted Signing |

Without a certificate, macOS builds are signed ad hoc. They run, but the first time macOS blocks them: people open **System Settings > Privacy & Security** and click **Open Anyway** (right-click > Open no longer works on macOS 15 and later). Unsigned Windows installers show a SmartScreen warning.

Every build sets Electron's fuses: no `ELECTRON_RUN_AS_NODE`, no `NODE_OPTIONS`, no `--inspect`, cookies encrypted, and the app code loaded only from its checked `app.asar`. Check a build with `npx @electron/fuses read --app <path to the app or executable>`.

## Updates

An app installs updates on its own only when electron-updater can check the download's signature:

| Build                                   | When a newer release is published                                                   |
| --------------------------------------- | ----------------------------------------------------------------------------------- |
| macOS, signed (`CSC_LINK`)              | Downloads it in the background; the top bar shows **Restart to update**             |
| Windows, signed with Azure              | The same; the installer's publisher must match the running app's                    |
| Linux, unsigned macOS, unsigned Windows | The top bar shows **Update available**, which opens the release page in the browser |

Linux builds never install updates themselves: there is no signature to check, and a `.deb` update would run as root. Apps with `PAPRISH_NO_UPDATES=1` and development builds don't check.
