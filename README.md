# Carrera Timing

Rundenzähler und Zeitmessung für Carrera DIGITAL 124/132 auf dem iPad.

## Was du brauchst
- Carrera AppConnect (30369) an der Control Unit
- iPad mit dem Browser **Bluefy** (Safari kann kein Bluetooth)

## So geht's
1. Die Seite in Bluefy öffnen und als Lesezeichen speichern.
2. „Bahn verbinden“ und `Control_Unit` auswählen. Keine andere Carrera-App darf verbunden sein.
3. Autos einmal über die Linie fahren (sie melden sich an), Namen und Fahrzeuge eintragen.
4. Autos direkt **vor** die Ziellinie stellen und „Rennen starten“.

Die erste Überfahrt startet die Uhr, ab der zweiten zählen die Runden. Rennen bleiben nur auf dem Gerät;
im Archiv kann man sie als Datei sichern. Tipp: Am iPad die automatische Sperre abschalten.

„Demo ohne Bahn“ zeigt alles mit simulierten Autos.

## Training, Bestenliste, Sektoren
- **Freies Training:** ohne Ampel und Ziel, nur Rundenzahl und Rundenzeiten.
- **Bestenliste:** speichert je Fahrer, Fahrzeug und Strecke die schnellste Runde mit Datum.
- **Sektorzeiten:** Mit einer oder zwei Carrera Check Lanes erscheinen S1 bis S3 von selbst, sobald
  das erste Auto darüberfährt. Ohne Check Lane bleiben die Spalten weg.

## Turniere, Ton und Ansagen
- **Turniere:** Fahrer eintragen, Modus wählen (K.o., Liga, Liga + Finale), auslosen. Die App sagt vor jedem
  Rennen an, wer welchen Regler bekommt, und verteilt die Regler ausgeglichen. Es fahren immer zwei gegeneinander.
- **Ton:** Soundeffekte und Sprachansagen lassen sich im Fahrerlager und im Rennen abschalten.

- **Eigene Ansagen:** Unter „🎙 Eigene Ansagen“ kann man die Sätze selbst einsprechen. Was fehlt, spricht die gewählte Stimme.
- **Fertige Stimme:** Die Dateien in `voice/` sind mit [Piper](https://github.com/OHF-Voice/piper1-gpl) und der Stimme
  [Thorsten](https://github.com/thorstenMueller/Thorsten-Voice) (CC0) von Thorsten Müller erzeugt.

## Entwicklung
`node test.js` prüft Protokoll und Rennlogik. Das Protokoll stammt aus
[carreralib](https://github.com/tkem/carreralib) von Thomas Kemmer (MIT).
Kein offizielles Produkt von Carrera.

## Lizenz
MIT, siehe [LICENSE](LICENSE). Protokollteile nach carreralib, siehe LICENSE-carreralib.
