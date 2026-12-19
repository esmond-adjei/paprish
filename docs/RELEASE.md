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

On Linux the desktop entry id is `paprish` (`paprish.desktop`), and the window's app id and `WM_CLASS` are `paprish`, so a pinned dock icon and the open window are one entry.

## Cut a release

1. Set `version` in `apps/desktop/package.json`, commit, and push.
2. `git tag v1.2.3 && git push origin v1.2.3`.
3. The **Desktop** workflow builds Linux, macOS (Apple silicon and Intel) and Windows, then puts every installer and the `latest*.yml` update files on a draft GitHub Release.
4. Check the draft and publish it. Installed apps find the update on their next start, download it in the background, and install it when the user restarts.

Run the workflow by hand (**Actions > Desktop > Run workflow**) to get installers as build artifacts without a release.

## Signing

Builds work unsigned. Each OS turns on signing when its secrets exist in the repository settings.

| OS      | Secrets (or variables)                                                                                                                                           | Effect                            |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| macOS   | `CSC_LINK` (base64 .p12 of a Developer ID Application certificate), `CSC_KEY_PASSWORD`                                                                           | Signed with hardened runtime      |
| macOS   | `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`                                                                                                       | Notarized                         |
| Windows | `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`; variables `AZURE_SIGN_ENDPOINT`, `AZURE_SIGN_ACCOUNT`, `AZURE_SIGN_PROFILE`, `AZURE_SIGN_PUBLISHER` | Signed with Azure Trusted Signing |

Without a certificate, macOS builds are signed ad hoc: they run, but people must right-click > Open the first time, and macOS won't install updates until the app is signed. Unsigned Windows installers show a SmartScreen warning.
