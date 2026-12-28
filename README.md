# Parrot Jumping Sumo – Home Assistant

Community app for controlling a Parrot Jumping Sumo through MQTT.
Experimental first release; no live hardware validation yet.

In Home Assistant OS: Settings → Apps → Install app → ⋮ → Repositories → Add. Do not use the Marketplace (it installs integrations, not apps).

[![Add app repository](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Fmanuel833%2Fparrot-sumo-ha)

Repository URL:

https://github.com/manuel833/parrot-sumo-ha

Install Parrot Jumping Sumo, configure the local robot IP, and start.
Requires a reachable MQTT broker. Movement and jumping are disabled initially.
See [app documentation](parrot_sumo/README.md) for safety and setup.
