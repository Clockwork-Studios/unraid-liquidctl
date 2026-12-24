# liquidctl Companion for Unraid

An Unraid companion plugin by Clockwork Studios that installs a self-contained [liquidctl](https://github.com/liquidctl/liquidctl) executable and provides configuration at `/Settings/liquidctl` under **Settings > User Utilities**.

## How it works

- The release bundle contains liquidctl 1.16.0, Python, and its Python dependencies in one PyInstaller executable.
- The bundle is extracted to `/usr/local/emhttp/plugins/liquidctl` at install and after each reboot.
- `/usr/local/bin/liquidctl` links to the bundled executable.
- Settings persist in `/boot/config/plugins/liquidctl`.
- The Unraid `started` event applies configured commands when enabled.
- The settings page can discover devices and read live temperatures, fan and pump duty and speed. It provides visual fixed-duty, temperature-curve, and LCD controls while preserving the raw command editor.

Unraid does not need Python, pip, a compiler, or a virtual environment.

## Build

The Linux release bundle must be built on Linux. GitHub Actions runs the build in a Debian Bullseye Python container for broad glibc compatibility:

```text
Actions > build > Run workflow
```

Download the `liquidctl-unraid` artifact and place its `.tgz` file in `dist/`.

To build directly on Linux instead:

```bash
VERSION=2026.12.24.6-beta PYTHON=python3 ./scripts/build-release.sh
```

## Local Unraid test

After the `2026.12.24.6-beta` GitHub release exists, copy the repository to `/mnt/user/temp/plugins/liquidctl`, then run:

```bash
installplg /mnt/user/temp/plugins/liquidctl/liquidctl.plg
liquidctl --version
liquidctl list --verbose
```

The locally opened manifest downloads its matching bundle from the GitHub release.

Open `/Settings/liquidctl` in the Unraid web interface.

## Install from GitHub

After publishing the `2026.12.24.6-beta` release, install this URL from **Plugins > Install Plugin**:

```text
https://raw.githubusercontent.com/Clockwork-Studios/unraid-liquidctl/beta/liquidctl.plg
```

Creating the matching `2026.12.24.6-beta` Git tag runs the build and publishes both required release assets automatically.

The bundled settings icon is a PNG version of the official `liquidctl_logo_v1_circle_256` asset from the [liquidctl repository](https://github.com/liquidctl/liquidctl).

## Startup commands

Enter one liquidctl command per line without the leading executable name:

```text
initialize all
set fan speed 40
set pump speed 80
```

Use liquidctl selection arguments such as `--match`, `--vendor`, or `--product` in **Global arguments** when commands should target a particular device.

## Optional OpenKraken LCD controls

Open **Settings → User Utilities → liquidctl Companion** and enable the optional OpenKraken integration on the same page. It includes unmodified OpenKraken v0.6.1 sensor, device, and LCD rendering modules (MIT license; see vendor/openkraken). No Qt desktop or extra listening port is needed.

Choose one of five LCD layouts, accent colour and update interval, then preview with current readings without initializing the cooler. Starting the live LCD is a separate confirmed hardware operation and obtains an exclusive lock on the Kraken; stop it before running liquidctl startup commands. It does not change fan or pump profiles. A normal stop restores the device's firmware liquid-temperature mode. The enable preference persists but live streaming does not automatically restart on boot. The Plus uses a single radiator fan RGB channel (0x29 / 16 LEDs or 0x2A / 24 LEDs), discovered and validated before any write. Fixed colour, host-scaled brightness and LED off are independent of live LCD. Last requested colour is recorded but not read back or reapplied at boot. Live LCD uploads on the Plus are blocked pending liquidctl PR #912; other desktop-only features are not included.

## Beta channel

Beta versions are published as GitHub prereleases. The installation/update manifest follows the `beta` branch, which is advanced only after a matching release bundle is published. The plugin ID and existing configuration remain unchanged when moving to a newer beta.
