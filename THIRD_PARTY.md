# Third-party notices

- **node-sumo** — ARSDK packet layout references and adapted code, MIT License, Acision (2015) and portions The Hybrid Group. [Upstream](https://github.com/alronz/node-sumo/tree/c619bd6e9e523dfa93901fba20977b9cea374aa3) · [License](parrot_sumo/LICENSE-node-sumo).
- **Jumping-PEAP** — CoyoteProd, [upstream pinned revision](https://github.com/CoyoteProd/Jumping-PEAP/tree/b6086d3878f0f918ef0816cae6063738ff21adc5). The adapted Wi-Fi installer implementation in `parrot_sumo/wifi_installer.py` and CLI entry point in `tools/wifi` are distributed under AGPL-3.0-only; the license is included in both directories. The tool fetches the upstream binaries and libraries from the pinned revision without bundling or changing them. Follow upstream license and source notices for those components.
- **standard-telnetlib** — pinned Python compatibility package for the removed standard-library module, [PyPI](https://pypi.org/project/standard-telnetlib/3.13.0/), PSF-2.0.
- **MQTT.js** — npm dependency, [upstream](https://github.com/mqttjs/MQTT.js); its dependency licenses are available in the installed packages.
- **Parrot ARSDK 3 protocols** — [protocol documentation](https://developer.parrot.com/docs/SDK3/ARSDK_Protocols.pdf). No proprietary firmware images are distributed here.

The original bridge/controller code has no additional blanket license notice at present. The separate third-party and adapted installer licenses remain applicable. Parrot and Home Assistant names identify compatible products; this independent project is not affiliated with either.
