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

`SUMO_LAN_IP` ist durch die tatsächlich vergebene IP zu ersetzen. Erst dann wird der WLAN-Autostart dauerhaft aktiviert. Mindestens 30 Sekunden warten, dann bei Bedarf neu starten. Ab Version 0.1.8 beginnt der WLAN-Wechsel kurz nach dem Systemstart. Nach drei fehlgeschlagenen Versuchen startet der Sumo einmal im originalen AP-Modus; beim nächsten regulären Neustart wird Client-Modus erneut versucht.

Bei einem Fehlschlag versucht der Sumo, zum originalen AP zurückzukehren. Falls nötig das Gerät manuell neu starten. Im Sumo-WLAN:

```sh
python3 install.py log
python3 install.py retry
```

Dauerhaften WLAN-Umbau deaktivieren:

```sh
python3 install.py rollback SUMO_LAN_IP
```

Bei nicht erreichbarem LAN den automatischen AP-Rückfall abwarten (bei älteren Skripten das 45-Sekunden-AP-Fenster nutzen); dann `python3 install.py rollback` ohne IP ausführen. Nach erfolgreicher Deaktivierung und kurzer Wartezeit neu starten. Die vollständige [WLAN-Anleitung](WIFI_SETUP.md) enthält Voraussetzungen, Rückfalloption, Dateiorte und Sicherheitsdetails.

## Bestehenden WLAN-Umbau beschleunigen

Wenn der Sumo bereits im Heimnetz erreichbar ist:

```sh
git pull
cd tools/wifi
python3 install.py upgrade SUMO_LAN_IP
```

Aus dem Repository-Stammverzeichnis ausführen. SSID und Passwort bleiben erhalten; die bisherigen Startskripte werden als `.previous` gesichert. Nach erfolgreicher Ausgabe das Gerät neu starten. Beim neuen Ablauf gibt es kein 45-Sekunden-AP-Fenster mehr; falls das Ziel-WLAN nicht erreichbar ist, folgt nach drei Versuchen ein AP-Fallback-Neustart. Weitere Details und Rückkehr zu den alten Skripten siehe [WLAN-Anleitung](WIFI_SETUP.md#upgrading-an-existing-wi-fi-conversion).

## App und Controller

Die App startet standardmäßig ohne Fahr-, Sprung- und Trickfreigabe. Erst mit sicherer Stromversorgung und freier Umgebung einzeln aktivieren.

Für den Controller: [controller.js](../parrot_sumo/controller.js) als Dashboard-Ressource einbinden und [controller.yaml](../parrot_sumo/controller.yaml) als manuelle Karte hinzufügen. Alternativ die Standardkarte [dashboard.yaml](../parrot_sumo/dashboard.yaml) nutzen.

Siehe [vollständige App-Dokumentation](../parrot_sumo/DOCS.md) für Konfiguration, MJPEG-Stream und Fehlerbehebung.

**Sicherheit:** Das originale Gerät besitzt eine ungeschützte Root-Telnet-Konsole. Nur in einem vertrauenswürdigen, möglichst getrennten IoT-Netz betreiben, keine Portweiterleitung ins Internet. Die WLAN-Modifikation wurde auf einem originalen Sumo getestet; der verallgemeinerte Installer und manche Tricks benötigen noch reale Tests.
