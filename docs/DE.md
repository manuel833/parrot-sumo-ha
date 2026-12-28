# Parrot Jumping Sumo – deutsche Anleitung

Mit dieser Community-App kannst du den originalen Parrot Jumping Sumo lokal über Home Assistant steuern, seine Kamera anzeigen, Positionen wechseln und die in der Firmware vorhandenen Tricks auslösen.

## Home Assistant installieren

1. Einstellungen → Apps → App installieren → Menü (⋮) → Repositories.
2. `https://github.com/manuel833/parrot-sumo-ha` hinzufügen.
3. **Parrot Jumping Sumo** installieren.
4. IP-Adresse des Roboters unter `sumo_ip` eintragen. Wenn Mosquitto als HA-App läuft, MQTT-Felder leer lassen.
5. App starten. Die Entitäten werden über MQTT Discovery automatisch erstellt.

Die Installation erfolgt im **App-Store**, nicht über HACS oder den Marketplace.

## WLAN-Umbau (optional)

Für die Nutzung im Heimnetz muss der Sumo als WLAN-Client verbunden sein. Die Original-Firmware wird dabei nicht geflasht, sondern um einen reversiblen, abgesicherten Start-Hook ergänzt. Wenn Home Assistant bereits direkt auf das WLAN des Sumo zugreifen kann, ist diese Änderung nicht notwendig.

Voraussetzungen: Original-Sumo, intakter Akku, 2,4-GHz-WPA2-Personal-Netz, DHCP, Mac/Linux mit Git und Python 3.9–3.12. Keine beschädigten oder provisorisch ungeeigneten Akkus benutzen.

**Vor dem Verbindungswechsel** (mit Internetzugriff):

```sh
git clone https://github.com/manuel833/parrot-sumo-ha.git
cd parrot-sumo-ha/tools/wifi
python3 install.py prepare
```

Dann mit dem originalen Sumo-WLAN verbinden:

```sh
python3 install.py install
```

SSID und Passwort werden abgefragt. Das Passwort steht nicht im Quellcode. Die MAC des eigenen Roboters wird zur Identifikation im Router angezeigt. Anschließend zurück ins Ziel-WLAN wechseln, die DHCP-Adresse des Roboters ermitteln und innerhalb von 10 Minuten nach erfolgreicher DHCP-Verbindung bestätigen:

```sh
python3 install.py confirm SUMO_LAN_IP
```

`SUMO_LAN_IP` ist durch die tatsächlich vergebene IP zu ersetzen. Erst dann wird der WLAN-Autostart dauerhaft aktiviert. Mindestens 30 Sekunden warten, dann bei Bedarf neu starten. Beim Boot ist der ursprüngliche AP ca. 45 Sekunden verfügbar, der Verbindungswechsel dauert anschließend noch einige Zeit.

Bei einem Fehlschlag versucht der Sumo, zum originalen AP zurückzukehren. Falls nötig das Gerät manuell neu starten. Im Sumo-WLAN:

```sh
python3 install.py log
python3 install.py retry
```

Dauerhaften WLAN-Umbau deaktivieren:

```sh
python3 install.py rollback SUMO_LAN_IP
```

Bei nicht erreichbarem LAN zuerst das originale Sumo-WLAN während des Starts nutzen; dann `python3 install.py rollback` ohne IP ausführen. Nach erfolgreicher Deaktivierung und kurzer Wartezeit neu starten. Die vollständige [WLAN-Anleitung](WIFI_SETUP.md) enthält Voraussetzungen, Rückfalloption, Dateiorte und Sicherheitsdetails.

## App und Controller

Die App startet standardmäßig ohne Fahr-, Sprung- und Trickfreigabe. Erst mit sicherer Stromversorgung und freier Umgebung einzeln aktivieren.

Für den Controller: [controller.js](../parrot_sumo/controller.js) als Dashboard-Ressource einbinden und [controller.yaml](../parrot_sumo/controller.yaml) als manuelle Karte hinzufügen. Alternativ die Standardkarte [dashboard.yaml](../parrot_sumo/dashboard.yaml) nutzen.

Siehe [vollständige App-Dokumentation](../parrot_sumo/DOCS.md) für Konfiguration, MJPEG-Stream und Fehlerbehebung.

**Sicherheit:** Das originale Gerät besitzt eine ungeschützte Root-Telnet-Konsole. Nur in einem vertrauenswürdigen, möglichst getrennten IoT-Netz betreiben, keine Portweiterleitung ins Internet. Die WLAN-Modifikation wurde auf einem originalen Sumo getestet; der verallgemeinerte Installer und manche Tricks benötigen noch reale Tests.
