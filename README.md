# NYM (NewYearMusic)

Musik genau zum richtigen Moment: **NYM** (NewYearMusic) legt einen Song mit Zielmarke oder zwei Songs (Intro + Outro) so auf einen frei wählbaren Zeitpunkt, dass der gewählte Moment – etwa der Drop – genau dann erklingt. Es gibt eine Web-App für den Browser und eine native iPhone-App. Beide arbeiten lokal, ohne Konto, Server oder Telemetrie.

## Was die App kann

- **Zieltreffer (ein Song):** Zielmarke in der Wellenform setzen (ziehen, ±1 s, ±0,1 s). Der Song startet so, dass die Marke genau zur gewählten Uhrzeit hörbar ist, und läuft danach weiter.
- **Intro + Outro:** Das Intro endet genau zum Zielpunkt, das Outro startet im selben Moment. Ist das Intro länger als die Restzeit, steigt die App an der passenden Stelle ein.
- **Frei wählbarer Zeitpunkt:** Datum und Uhrzeit lokal, mit Schnellwahl „In 1 Minute“, „In 5 Minuten“, „Nächste Stunde“, „Mitternacht“. Die Zeitzone wird mitgespeichert.
- **Klare Zustände:** Bereit, scharfgeschaltet, läuft (Intro / Song / Outro), Ziel erreicht, Zielpunkt vorbei, freie Wiedergabe, beendet, unterbrochen, Fehler.
- **Zu spät geöffnet:** kein heimlicher Start. Die App bietet „Ab Zielmarke“ / „Von vorn“ bzw. „Outro von vorn“ / „Im Takt fortsetzen“ an.
- **Bibliothek:** Songs und Cues werden lokal gespeichert, Cues lassen sich öffnen, duplizieren und löschen.
- **Formate:** MP3, M4A/AAC, WAV, OGG/Opus – alles, was der Browser bzw. iOS dekodieren kann. Grenzen: 50 MB und 20 Minuten pro Datei.

## Web-App starten

Voraussetzung: Node.js 20.19+ (oder 22.12+) und npm.

```sh
cd web
npm install
npm run dev
```

Dann <http://localhost:5173> öffnen. Produktionsbuild und Tests:

```sh
npm run build     # Typprüfung + Build nach web/dist
npm run preview   # Build lokal ausliefern
npm test          # 45 Vitest-Tests der Zeit- und Formatlogik
```

Auf der Bühne **Beispiel-Cue laden** wählen: Zwei synthetische Demo-Songs werden importiert und ein Intro-+-Outro-Cue mit Ziel in 40 Sekunden angelegt. **Scharf schalten** plant Intro und Outro auf der Audio-Uhr des Browsers; das Intro startet automatisch, das Outro übernimmt zum Zielpunkt.

Alles bleibt im Browser (IndexedDB). Für zuverlässige Wiedergabe muss der Tab geöffnet und der Bildschirm an bleiben; die App fordert, wo möglich, einen Screen Wake Lock an. Wird der Audio-Kontext vom Browser angehalten, plant die App beim Zurückkehren aus der aktuellen Uhrzeit neu – oder sagt ehrlich, dass der Zielpunkt vorbei ist.

## iOS-App starten

Voraussetzung: macOS mit Xcode 15 oder neuer (iOS-17-SDK) und ein iPhone-Simulator oder -Gerät.

1. `ios/NewYearMusic.xcodeproj` in Xcode öffnen.
2. Schema **NewYearMusic** und als Ziel einen iPhone-Simulator (z. B. iPhone 15) wählen.
3. Für ein echtes Gerät unter *Signing & Capabilities* ein Team setzen (Bundle-ID `de.newyearmusic.app`).
4. Mit `⌘R` starten, in der App **Beispiel-Cue laden** antippen und **Scharf schalten**.
5. Tests: `⌘U` bzw. `xcodebuild test -project NewYearMusic.xcodeproj -scheme NewYearMusic -destination 'platform=iOS Simulator,name=iPhone 15'`.

Details zu Aufbau, Hintergrundwiedergabe, lokalen Mitteilungen und Grenzen stehen in [`ios/README.md`](ios/README.md). Die iOS-App nutzt SwiftUI und AVAudioEngine, keine externen Pakete. Die Demo-Musik ist auch dort gebündelt.

> **Wichtig:** In der Umgebung, in der dieses Repository entstand, gab es kein macOS und kein Xcode. Die iOS-App wurde deshalb **nicht kompiliert und nicht ausgeführt**. Geprüft wurden nur Projektstruktur, Referenzen, Info.plist, Assets und Dateibestand über `python3 ios/tools/validate_project.py` sowie eine Syntaxprüfung der Swift-Dateien. Der erste echte Build und die XCTest-Suite stehen noch aus.

## Projektstruktur

```
web/                    Web-App (React 19, TypeScript, Vite 8, Vitest)
  src/lib/timing.ts     reine Zeitmathematik + Phasenmodell (Quelle für Engine, UI, Tests)
  src/lib/audioEngine.ts  Web Audio: Scheduling auf der AudioContext-Uhr, Latenzausgleich, Resync
  src/lib/format.ts     deutsche Formatierung, Zeitzonen-Umrechnung, Schnellwahl
  src/lib/db.ts         IndexedDB (Tracks inkl. Blob, Cues, Einstellungen)
  src/components/       Stage, CueSheet, Timeline, WaveformPicker, LibraryView, Icons
  src/styles.css        Designsystem „Zeitpartitur“ inkl. responsiver Regeln
  public/               Demo-Musik, lokale Schriften (OFL), Icons, Manifest
ios/                    native iPhone-App (SwiftUI, iOS 17+, AVAudioEngine)
  NewYearMusic.xcodeproj/
  NewYearMusic/         Models, Timing/CuePlanner, Audio, Persistence, Design, Views
  NewYearMusicTests/    XCTest-Suite für die Zeitlogik
  tools/                Projekt-, Icon- und Demo-Generator sowie statische Prüfung
scripts/                Synthese der Demo-Musik (Python, Standardbibliothek)
DESIGN.md               Designsystem und Gestaltungsregeln
PRODUCT.md              Produktkontext
```

Die zwei zuerst geschriebenen Arbeitspläne (`docs/plans/web.md`, `docs/plans/ios.md`) sind bewusst **nicht** Teil des Repositories und stehen nur lokal.

## Zeitsteuerung in Kürze

- **Ein Song:** Ziel `T`, Zielmarke `P`, Dauer `D` → Start `T − P`, Ende `T + (D − P)`. Die Position wird aus der Wanduhr abgeleitet.
- **Intro + Outro:** Intro-Start `T − D_Intro`, Outro-Start `T`, Ende `T + D_Outro`.
- **Web:** Quellen werden als `AudioBufferSourceNode` mit `start(when, offset)` auf der `AudioContext`-Uhr geplant, nicht per Timer. Die Ausgabelatenz (`baseLatency + outputLatency`, begrenzt auf 0,5 s) wird herausgerechnet. Bei späterem Einstieg sorgt ein kleiner Vorlauf plus Offset dafür, dass Zielmarke und Übergabe trotzdem exakt sitzen. Nach Suspendierung wird anhand eines monotonen Ankers neu geplant.
- **iOS:** `AVAudioEngine` mit Host-Time-Scheduling in `PlaybackEngine.swift`, Audio-Session für Hintergrundwiedergabe, lokale Mitteilung zur Startzeit, Resync nach Unterbrechungen. Die reine Planungslogik liegt in `CuePlanner.swift` und wird von den XCTests abgedeckt.

## Demo-Musik und Schriften

- Die Demo-Tracks „Night Signal“ (24 s) und „First Light“ (30 s) sind mit [`scripts/generate_demo_audio.py`](scripts/generate_demo_audio.py) selbst synthetisiert und als MP3 (160 kbit/s) in `web/public/demo/` bzw. `ios/NewYearMusic/Resources/Demo/` gebündelt. Keine fremden Aufnahmen, keine Lizenzfragen.
- Schriften: **Bricolage Grotesque** (Display, Ziffern) und **Hanken Grotesk** (UI), selbst gehostet unter `web/public/fonts/` mit den SIL-OFL-Lizenztexten `OFL-BricolageGrotesque.txt` und `OFL-HankenGrotesk.txt`. Die iOS-App nutzt die Systemschrift (SF).

## Was geprüft ist – und was nicht

**Geprüft (Web):**

- `npx tsc --noEmit` fehlerfrei, `npm run build` erfolgreich, 45/45 Vitest-Tests grün (Zeitmathematik, zu spät/beendet, Paar-Übergänge, Latenzausgleich, Zeitzonen, Schnellwahl, Formatierung).
- Im echten Chromium-Browser (automatisiert, Desktop 1440×900 und Mobil 390×844) durchgespielt und per Screenshot geprüft:
  - Demo-Paar-Cue: scharf schalten → Intro startet automatisch nach Countdown → zum Zielpunkt wechselt die Anzeige auf das Outro (Position 0:00) → Cue endet mit „Beendet“ und Wiederholungsoptionen.
  - Einzel-Song-Cue: Song und Zielmarke wählen, Zeitpunkt setzen, speichern, laden nach Reload; Einstieg im laufenden Song, Zielmarke erreicht bei 0:05 zum richtigen Zeitpunkt, Song läuft weiter bis zum Ende.
  - Zielpunkt verpasst: „Zielpunkt vorbei“, kein Auto-Start, „Ab Zielmarke“ startet freie Wiedergabe, Stoppen funktioniert.
  - Song-Upload: gültige MP3 wird dekodiert, mit Dauer/Größe/Wellenform in der Bibliothek geführt; ungültige Datei liefert eine verständliche Fehlermeldung.
  - Validierung leerer Cues, Duplizieren und Löschen von Cues, Persistenz über Reload, keine horizontalen Überläufe auf 390 px.
- Die tatsächliche hörbare Ausgabe (Lautsprecher/Kopfhörer) und das Verhalten bei gesperrtem Bildschirm oder suspendiertem Tab konnten im Headless-Browser nicht überprüft werden; die Zeitplanung ist über DOM-Zustände, Logs und Unit-Tests belegt.

**Nicht geprüft (iOS):**

- Kein Build, kein Simulatorlauf, keine XCTest-Ausführung, keine visuelle Prüfung der iOS-Oberfläche – dafür fehlte Xcode/macOS.
- Die `project.pbxproj` ist von Hand erzeugt; mögliche Compilerfehler oder Projektkorrekturen in Xcode sind nicht ausgeschlossen.
- Hintergrundwiedergabe, lokale Mitteilungen, Unterbrechungen und Latenz auf echten Geräten müssen in Xcode getestet werden.

## Offene Punkte

1. iOS-Projekt in Xcode öffnen, bauen und die XCTests laufen lassen; Fehler beheben.
2. Auf echter Hardware prüfen: hörbare Zielgenauigkeit (Web und iOS), Bluetooth-/Kopfhörer-Latenz, Hintergrund-/Sperrbildschirmverhalten, Wake Lock, lokale Mitteilungen.
3. Web auf echten Mobilgeräten (insbesondere iOS Safari) testen; native Datums-/Uhrzeitfelder folgen dort der Gerätesprache.
