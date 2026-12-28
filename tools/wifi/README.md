# Jumping Sumo Wi-Fi setup tool

Experimental reversible client-mode installer for the original Jumping Sumo. This is **not a firmware flasher**.

- Read the [full installation and rollback guide](../../docs/WIFI_SETUP.md) before running.
- Uses Python 3.9–3.12 and Git (Python 3.13+ requires the pinned compatibility package standard-telnetlib).
- App 0.2.0+ can update an existing enabled conversion directly from the controller. Both use the same [installer implementation](../../parrot_sumo/wifi_installer.py).
- Prompts for your network credentials locally; never hardcode them.
- Adapted from [Jumping-PEAP](https://github.com/CoyoteProd/Jumping-PEAP), revision b6086d3878f0f918ef0816cae6063738ff21adc5.
- Installer source is AGPL-3.0-only; see [LICENSE-AGPL-3.0](LICENSE-AGPL-3.0). Upstream binaries are downloaded at install preparation, not distributed here.

The generalized installer has been checked locally, but it has not yet been rerun on a real robot. The earlier device-specific workflow was verified on an original Sumo.
