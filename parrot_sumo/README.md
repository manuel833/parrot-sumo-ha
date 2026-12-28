# Parrot Jumping Sumo für Home Assistant OS

Version 0.1.6 – lokale Home-Assistant-App für den originalen Jumping Sumo.
Die App läuft in HA OS, nicht auf dem Roboter. Kein erneutes Flashen nötig.
Standard-IP 192.168.2.1. Bei Heimnetz-Umbau die tatsächliche IP eintragen.
Bei einem Heimnetz-Umbau am Router möglichst eine DHCP-Reservierung einrichten.

## Installieren auf HA OS

1. ZIP entpacken. Den vollständigen Ordner **parrot_sumo** (nicht die ZIP)
   in den Samba-Share **addons** von Home Assistant kopieren. Der Ordner
   muss dort direkt config.yaml, Dockerfile, bridge.js usw. enthalten.
   Am Mac: Finder → Gehe zu → Mit Server verbinden → smb://homeassistant.local/addons
   (alternativ die tatsächliche Home-Assistant-IP verwenden).
   Voraussetzung: Samba share App aktiviert; alternativ Terminal/SSH mit
   Zugriff auf /addons bzw. /local_apps verwenden. Nicht in /config/custom_components kopieren.
2. HA: Einstellungen → Apps → App-Store → Drei-Punkte-Menü → Nach Updates suchen.
   Unter „Lokale Apps” sollte „Parrot Jumping Sumo” erscheinen.
3. Installieren. Der erste Build benötigt Internetzugriff auf Docker Hub und npm.
4. Konfiguration: sumo_ip auf die tatsächliche IP einstellen. MQTT-Felder leer lassen, wenn
   der MQTT-Broker als Mosquitto-App in HA läuft. Die App holt dessen Zugangsdaten
   über den Supervisor. Bei externem Broker mqtt_host, mqtt_port, mqtt_tls,
   mqtt_user und mqtt_password eintragen.
5. App starten. Protokoll öffnen. Erfolgreich sind „MQTT verbunden” und
   „Sumo ARSDK verbunden”. Der Sumo muss eingeschaltet und im Heimnetz sein.
6. Einstellungen → Geräte & Dienste → MQTT → Geräte → Parrot Sumo.
   Autodiscovery muss aktiv sein (Standard). Kein YAML in configuration.yaml nötig.

## Bedienung

Automatisch angelegte Entitäten:
* binary_sensor.parrot_sumo_online
* sensor.parrot_sumo_battery
* sensor.parrot_sumo_posture
* camera.parrot_sumo_camera (JPEG-Einzelbilder über MQTT, ca. 2/s gesendet,
  Home Assistant kann die Anzeige langsamer aktualisieren)
* number.parrot_sumo_speed (10–40 %, Standard 20 %)
* button.parrot_sumo_forward / backward / left / right / stop
* button.parrot_sumo_jump_high / jump_long

Fahrbefehle wirken standardmäßig 450 ms, keine Dauerschaltung.
Bei Telemetrieverlust setzt die Bridge den Sollwert auf null und verbindet
sich neu. Sie kann bei unterbrochenem Funk jedoch keinen garantierten Stopp
am Fahrzeug auslösen. Retained MQTT-Befehle werden ignoriert. Für den
ersten Test muss die Stromversorgung zuverlässig und für Motorlast geeignet
sein. Nicht mit einem beschädigten LiPo betreiben. Erst danach
enable_drive auf true setzen, App neu starten und Räder zunächst frei
drehen lassen. enable_jump bleibt standardmäßig false; nur mit geeignetem
intaktem Akku, freier Umgebung und Jumper-Position aktivieren.
Springen benötigt zusätzlich >=30 % gemeldeten Akku und keine Akkuwarnung.
Die Sprungmechanik ist nicht für einen Test mit provisorischer Versorgung gedacht.

Die Datei dashboard.yaml ist eine einzelne manuelle Lovelace-Karte:
Dashboard bearbeiten → Karte hinzufügen → Manuell → kompletten Inhalt
einfügen. Falls HA die IDs wegen vorhandener gleichnamiger Entitäten ändert,
die IDs im YAML anpassen.

## Positionen und Tricks (0.1.6)

Mit intaktem Akku, freier Umgebung und direkter Sicht auf den Roboter
`enable_tricks: true` aktivieren. Neue MQTT-Buttons: posture_standing,
posture_jumper, posture_kicker sowie trick_spin, trick_tap, trick_slow_shake,
trick_metronome, trick_ondulation, trick_spin_jump, trick_spin_posture,
trick_spiral und trick_slalom (jeweils button.parrot_sumo_...). Die
Tricks verwenden die Firmware-eigenen Animationen, keine künstlichen
Fahrsequenzen. Dreh-Sprung braucht zusätzlich `enable_jump: true`
und die Jumper-Position. STOP bricht die Animation ab; ein Fahrbefehl
unterbricht einen Trick. Bei Verbindungsverlust ist ein Stopp nicht
garantiert. Nicht mit provisorischer Stromversorgung ausprobieren.

## Erweiterte Fernsteuerung

Optional controller.js als JavaScript-Modul-Ressource im Dashboard registrieren
und controller.yaml als manuelle Karte hinzufügen. Die Karte nutzt dieselben
MQTT-Entitäten. Gedrückthalten sendet wiederholt kurze Fahrimpulse; Loslassen
sendet STOP. Bei Netzwerkverlust ist STOP nicht garantiert, daher immer
in direkter Sichtweite steuern und nur mit intakter Stromversorgung.

## Optional: echter MJPEG-Stream für go2rtc / HA

In der App-Konfiguration mjpeg_port auf z. B. 8098 setzen und neu starten.
Nur im vertrauenswürdigen LAN verwenden, der Endpunkt selbst hat keine
Authentifizierung; niemals ins Internet weiterleiten.
* Stream: http://HA-IP:8098/stream.mjpg
* Standbild: http://HA-IP:8098/snapshot.jpg

HA: Einstellungen → Geräte & Dienste → Integration hinzufügen → MJPEG IP Camera,
beide URLs eintragen. Im Dashboard die Kamera-Entität ersetzen und
camera_view: live setzen. Alternativ die Stream-URL in go2rtc verwenden.

## Fehlerbehebung

* MQTT verbunden, aber keine Entitäten: MQTT-Integration/Discovery prüfen;
  falls Berechtigungen eingeschränkt sind, homeassistant/# und parrot_sumo/# zulassen.
* Sumo offline: Die Bridge versucht nach 3, 6, 12 und höchstens 15 Sekunden erneut zu verbinden. Wiederholte Offline-Meldungen sind auf etwa eine pro Minute begrenzt.
* Sumo Discovery Timeout: Verbindung von HA zu 192.168.2.1 TCP 44444 prüfen.
  Keine andere Fernsteuerungs-App während des Tests verwenden.
* Keine UDP-Telemetrie: HA muss UDP 43210 vom Sumo erreichen; VLAN/Firewall
  prüfen. Sumo akzeptiert normalerweise die Discovery und den UDP-Port 54321.
* Keine Kamera: camera_enabled prüfen. Seit 0.1.4 ist die Kamera standardmäßig aus und wird pro Verbindung nur einmal angefordert. Nach zwei frühen Verbindungsabbrüchen ohne Kamerabild wird die Kamera bis zum App-Neustart deaktiviert. Im normalen Betrieb verbindet sich die Kamera nach Neustart des Roboters automatisch wieder.
* MQTT-Kamera zeigt kein flüssiges Video: optionalen MJPEG-Endpunkt nutzen.
* Rückgängig: App stoppen/deinstallieren. Das verändert den Sumo weder
  beim Installieren noch beim Deinstallieren. Retained Discovery-Einträge
  ggf. im MQTT-Broker für homeassistant/+/parrot_sumo_+/config einzeln löschen
  (MQTT-Wildcards sind nur zum Abonnieren, nicht zum Publizieren).
* Telnet auf dem Sumo ist als root ohne Passwort zugänglich. Möglichst
  eigenes IoT-Netz, keine Portweiterleitungen zum Sumo.

## Quelle und Teststand

ARSDK-3-Paketstruktur aus https://github.com/alronz/node-sumo
(Commit c619bd6e9e523dfa93901fba20977b9cea374aa3, MIT; Lizenz beiliegend).
Transport für UDP-Telemetrie, MJPEG-Zusammensetzung, Statusüberwachung
und begrenzte Fahrt adaptiert. MQTT-Integration nach offizieller HA-Doku:
https://www.home-assistant.io/integrations/mqtt/
https://www.home-assistant.io/integrations/camera.mqtt/
https://developers.home-assistant.io/docs/apps/configuration/

Getestet: Node-Syntax, ARSDK-Paketaufbau, ACK/Pong, Batterie, JPEG-Fragmente,
TCP-Discovery und UDP-Testserver, automatischer Stopp nach Ablauf.
Nicht getestet: echte Hardware, HA-Supervisor-Installationsbuild und tatsächliche
MQTT-Discovery in einer realen HA-Instanz. Version 0.1.4 ist ein erster Teststand.
