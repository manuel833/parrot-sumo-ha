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

Ab App-Version 0.2.1 geht das direkt in Home Assistant: In der App-Konfiguration `enable_maintenance: true` aktivieren und die App neu starten. Im sichtbaren Bereich **Sumo WLAN-Update** zuerst **Prüfen** (echte Skript-Prüfsummen), dann **Update installieren**. Version, Fortschritt und Fehler werden angezeigt. Die App verwendet automatisch die konfigurierte Sumo-IP. Die Zugangsdaten bleiben unverändert, Fahrbefehle sind währenddessen gesperrt. Erst nach Erfolg bei stabiler Stromversorgung manuell neu starten. Danach die Wartungsfreigabe wieder deaktivieren.

Alternativ über den Mac (bereits erreichbarer Sumo):

```sh
git pull
cd tools/wifi
python3 install.py upgrade SUMO_LAN_IP
```

Aus dem Repository-Stammverzeichnis ausführen. SSID und Passwort bleiben erhalten; die bisherigen Startskripte werden als `.previous` gesichert. Nach erfolgreicher Ausgabe das Gerät neu starten. Beim neuen Ablauf gibt es kein 45-Sekunden-AP-Fenster mehr; falls das Ziel-WLAN nicht erreichbar ist, folgt nach drei Versuchen ein AP-Fallback-Neustart. Weitere Details und Rückkehr zu den alten Skripten siehe [WLAN-Anleitung](WIFI_SETUP.md#upgrading-an-existing-wi-fi-conversion).

### Direkt über das originale Sumo-WLAN aktualisieren

Falls der bereits umgebaute Sumo dauerhaft im AP-Rückfallmodus erreichbar ist, verbinde den Computer direkt mit seinem WLAN. Lade das Repository **vorher im Internet** auf den neuesten Stand. Dann mit bestehender WLAN-Installation:

```sh
python3 tools/wifi/install.py upgrade 192.168.2.1
```

Der Befehl wird im Repository-Stammverzeichnis ausgeführt und verwendet hier die originale AP-IP statt einer LAN-IP. Kein `prepare`, keine neue Passworteingabe und keine erneute Erstinstallation notwendig. Nicht während des kurzen AP-Fensters eines alten Startskripts aktualisieren: Der Sumo könnte sonst während des Schreibens ins Heimnetz wechseln. Wenn das originale WLAN nur kurz erscheint, warte auf einen stabilen AP-Rückfall oder führe das Update über die LAN-Verbindung aus. Erst nach erfolgter Bestätigung der Aktualisierung bei stabiler Stromversorgung neu starten.

Bei einem Sumo ohne bestehende aktivierte WLAN-Konvertierung stattdessen die [Erstinstallation](WIFI_SETUP.md) verwenden.

## App und Controller

Die App startet standardmäßig ohne Fahr-, Sprung- und Trickfreigabe. Erst mit sicherer Stromversorgung und freier Umgebung einzeln aktivieren.

Die App kopiert den Controller ab 0.2.0 automatisch in den Home-Assistant-Konfigurationsordner. In **Einstellungen → Dashboards → Ressourcen** einmal die JavaScript-Modul-Ressource `/local/parrot-sumo/controller.js?v=0.2.3` hinzufügen (bei einer alten Ressource nur die URL aktualisieren). Danach im Dashboard den Parrot Sumo Controller wählen oder diese Karte anlegen:

```yaml
type: custom:parrot-sumo-controller
entity: binary_sensor.parrot_sumo_online
```

Die Karte erkennt die übrigen Entitäten desselben MQTT-Geräts selbstständig und bietet Kamera, Fahr-/Lenk-Joysticks, Stopptaste, Akku, Positionen, Sprünge, Tricks und Wartung. Beide Joysticks können gleichzeitig benutzt werden. Die Kamera nutzt MQTT-Einzelbilder (bis zu 8 Bilder/s), verwirft bei Engpässen alte Bilder und lädt ohne Warteschlange. Die Fahrbestätigung zeigt, ob die App den Joystick-Befehl angenommen hat. Bei Problemen können die Direkttasten unabhängig getestet werden. Alternativ die Standardkarte [dashboard.yaml](../parrot_sumo/dashboard.yaml) nutzen.

Siehe [vollständige App-Dokumentation](../parrot_sumo/DOCS.md) für Konfiguration, MJPEG-Stream und Fehlerbehebung.

**Sicherheit:** Das originale Gerät besitzt eine ungeschützte Root-Telnet-Konsole. Nur in einem vertrauenswürdigen, möglichst getrennten IoT-Netz betreiben, keine Portweiterleitung ins Internet. Die WLAN-Modifikation wurde auf einem originalen Sumo getestet; der verallgemeinerte Installer und manche Tricks benötigen noch reale Tests.


## Unterstützung und Danksagung

Wenn dir die Home-Assistant-App gefällt, kannst du die Weiterentwicklung freiwillig über [☕ Buy Me a Coffee – Manuel833](https://buymeacoffee.com/manuel833) unterstützen.

Vielen Dank an [CoyoteProd/Jumping-PEAP](https://github.com/CoyoteProd/Jumping-PEAP) als Grundlage des optionalen WLAN-Installers (AGPL-3.0) und [node-sumo](https://github.com/alronz/node-sumo) für die ARSDK-Protokollgrundlage (MIT). Die Spenden unterstützen die Home-Assistant-App, den Controller und deren Weiterentwicklung. [Lizenzen und Quellen](../THIRD_PARTY.md).
