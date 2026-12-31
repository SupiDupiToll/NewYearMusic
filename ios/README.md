# NYM (NewYearMusic) – native iOS-App

Native iPhone-App (SwiftUI, iOS 17+), die lokale Audiodateien zeitgenau auf einen frei wählbaren Zeitpunkt legt.

- **Zieltreffer:** Ein Song startet so, dass eine frei gewählte Zielmarke im Song (z. B. der Drop) genau zur gewählten Uhrzeit hörbar ist.
- **Intro + Outro:** Das Intro endet genau zum Zeitpunkt, das Outro beginnt im selben Moment. Ist das Intro länger als die Restzeit, steigt die App automatisch an der passenden Stelle ein.
- **Frei wählbarer Zeitpunkt:** Jedes Datum und jede Uhrzeit, nicht nur Silvester.
- **Countdown, Zeitpartitur, klare Rollenanzeige** (Intro / Song / Outro) und Songauswahl über den iOS-Dateiauswähler.
- **Lokal:** Songs, Cues und Einstellungen bleiben auf dem Gerät. Kein Konto, kein Server, keine Telemetrie.

## Voraussetzungen

- macOS mit **Xcode 15 oder neuer** (iOS-17-SDK).
- iPhone mit iOS 17+ oder ein iOS-17-Simulator.
- Keine externen Pakete, keine Abhängigkeiten, kein `pod install` / Swift Package Resolution.
- Für ein echtes Gerät: Apple-ID bzw. Entwicklungsteam in Xcode (siehe unten).

## Starten

1. `ios/NewYearMusic.xcodeproj` in Xcode öffnen.
2. Oben das Schema **NewYearMusic** und als Ziel einen iPhone-Simulator (z. B. iPhone 15) oder ein angeschlossenes iPhone wählen.
3. Für ein echtes Gerät: Target **NewYearMusic** → Tab **Signing & Capabilities** → unter *Team* dein Entwicklungsteam wählen. Die Bundle-ID `de.newyearmusic.app` kann bei Bedarf auf eine eigene ID umgestellt werden. Für den Simulator ist kein Team nötig.
4. **Run** (`⌘R`).
5. In der App auf **Beispiel-Cue laden** tippen: Die beiden gebündelten Demo-Songs werden importiert und ein Cue „Demo: Mitternacht“ mit Ziel in rund 40 Sekunden angelegt. Mit **Scharf schalten** startet das Intro automatisch und geht am Zielpunkt sample-genau ins Outro über.

Alternativ einen eigenen Cue anlegen: **+** in der Toolbar → Titel, Ablauf („Ein Song“ oder „Intro + Outro“), Songs wählen bzw. importieren, ggf. Zielmarke in der Wellenform setzen, Zeitpunkt wählen (Schnellwahl-Chips oder DatePicker) → **Cue speichern**.

### Tests

- In Xcode: `⌘U` (Schema NewYearMusic, Test-Target `NewYearMusicTests`).
- Auf der Kommandozeile:

```sh
xcodebuild test \
  -project NewYearMusic.xcodeproj \
  -scheme NewYearMusic \
  -destination 'platform=iOS Simulator,name=iPhone 15'
```

Die Unit-Tests prüfen die reine Zeitlogik in `Timing/CuePlanner.swift` (Start/Ende, Countdown, Warten, Einstieg mit Latenzausgleich, Paar-Übergang, zu spät, beendet, Mitternacht, Sommer-/Winterzeit, Validierung).

### Statische Prüfung ohne Xcode

```sh
python3 tools/validate_project.py
```

Prüft die Projektstruktur (`project.pbxproj`, Scheme, Build-Dateien, Dateipfade), Info.plist, Asset-JSON, Demo-Dateien und eine grobe Klammerbilanz der Swift-Dateien. Das ist **kein** Compiler- oder Laufzeittest.

## Aufbau

```
ios/
  NewYearMusic.xcodeproj/            Xcode-Projekt (Scheme „NewYearMusic“ geteilt)
  NewYearMusic/
    NewYearMusicApp.swift            Einstieg, erzeugt Store + Engine
    Models/Track.swift               Song-Metadaten inkl. 240 Wellenform-Peaks
    Models/Cue.swift                 Cue, CueTiming, CueMode
    Models/CuePlan.swift             Plan, Quellen, Late-Optionen, Formatierung
    Timing/CuePlanner.swift          reine Zeitlogik (Foundation, testbar)
    Persistence/CueStore.swift       JSON-Zustand + Audio-Kopien, Import, Demo
    Audio/AudioLibrary.swift         Kopie, Dauer, Peaks via AVAudioFile
    Audio/PlaybackEngine.swift       AVAudioEngine, Host-Time-Scheduling, Resync
    Design/Theme.swift               Farben, Knopfstile, Banner
    Views/RootView.swift             TabView „Bühne“ / „Bibliothek“, Editor-Sheet
    Views/StageView.swift            Bühne: Countdown, Rollen, Aktionen, Ablauf
    Views/TimelineView.swift         „Zeitpartitur“ (CueTimelineView, Canvas)
    Views/WaveformPicker.swift       Zielmarken-Auswahl im Einzelsong
    Views/CueEditorView.swift        Formular-Sheet zum Anlegen/Bearbeiten
    Views/TrackPickerView.swift      Songauswahl + Dateiimport
    Views/LibraryView.swift          Cues und Songs verwalten
    Resources/Demo/                  night-signal.mp3, first-light.mp3
    Assets.xcassets/                 AppIcon, AccentColor, LaunchBackground
    Info.plist                       UIBackgroundModes audio, LaunchScreen, u. a.
  NewYearMusicTests/CuePlannerTests.swift
  tools/generate_xcodeproj.py        erzeugt die project.pbxproj deterministisch
  tools/generate_icon.py             erzeugt AppIcon-1024.png (RGB, ohne Alpha)
  tools/generate_demo_audio.py       synthetisiert die Demo-Tracks (WAV)
  tools/validate_project.py          statische Projektprüfung
```

## Architektur und Zeitsteuerung

### Reine Zeitlogik

`CuePlanner` kennt weder Audio noch UI. Alle Zeiten sind absolute `Date`-Werte (UTC-Epoch); die Anzeige nutzt die im Cue gespeicherte Zeitzone (`timeZoneIdentifier`).

- **Zieltreffer:** Dauer `D`, Marke `P`. `S = T − P`, `E = T + (D − P)`.
- **Paar:** Intro-Dauer `D_i`, Outro-Dauer `D_o`. `S = T − D_i`, `E = T + D_o`.
- **`planEntry(plan:now:latency:lead:)`** liefert:
  - `.wait(sources)`: Idealer Start liegt noch nach `now + lead + latency`. Der Einzelsong startet bei `S` mit Offset 0; beim Paar startet das Intro bei `S` mit Offset 0 und das Outro bei `T` mit Offset 0.
  - `.join(sources)`: Nach dem idealen Start, aber vor `T`. Der erste Sample wird zur hörbaren Zeit `now + lead + latency` mit dem Offset gestartet, der zur idealen Timeline an dieser Zeit gehört. Beim Paar wird das Outro zusätzlich bei `T` geplant. So landet der laufende Song bzw. das Intro trotz späterem Einstieg exakt am Zielpunkt.
  - `.late(state)`: `now ≥ T`. Kein automatischer Start. Optionen: Zieltreffer „Ab Zielmarke“ / „Von vorn“; Paar „Outro von vorn“ und – solange das Outro noch liefe – „Im Takt fortsetzen“ (Offset = Zeit seit `T` plus Vorlauf und Latenz). Das verpasste Intro wird nicht nachgeholt.
  - `.finished`: `now ≥ E`.
- **Latenz:** `latency = AVAudioSession.outputLatency + engine.outputNode.presentationLatency`, begrenzt auf 0…0,5 s. Der erste Renderzeitpunkt ist `hörbarer Start − latency`; der Vorlauf `lead` beträgt 60 ms.
- **Grenzen:** 50 MB und 20 Minuten pro Datei; die Zielmarke muss `0 ≤ P < D` erfüllen.

### Audio-Pipeline (`PlaybackEngine`)

- Eine frische `AVAudioEngine` mit zwei `AVAudioPlayerNode`s: `introNode` spielt den Einzelsong oder das Intro, `outroNode` das Outro. Beide werden mit dem Format ihrer `AVAudioFile` an den `mainMixerNode` angeschlossen.
- `AVAudioSession` mit Kategorie `.playback` (spielt auch bei Stummschalter und im Hintergrund); `UIBackgroundModes = audio` ist in `Info.plist` gesetzt.
- **Scheduling:** Jede Quelle wird mit `scheduleSegment(file, startingFrame:, frameCount:, at: nil, completionHandler: nil)` vorbereitet. Der Start erfolgt über `node.play(at: AVAudioTime(hostTime:))`. Die Host-Zeit kommt aus `mach_absolute_time()` plus `AVAudioTime.hostTime(forSeconds: max(0, startAt − now − latency))`.
- **Übergabe Intro → Outro:** Beide Nodes hängen an derselben Engine und werden auf derselben Host-Zeit-Achse gestartet. Das Intro endet durch seine Segmentlänge rechnerisch bei `T`, das Outro startet bei `T`. Kein Timer löst den Übergang aus; der 200-ms-Ticker aktualisiert nur UI-Zustand, Now Playing und Aufräumarbeiten.
- **Späte Wiedergabe:** `startLate(choice:cue:store:)` plant genau eine Quelle (Song ab Marke/von vorn bzw. Outro von vorn/im Takt) mit Vorlauf und hält den Zustand in `lateContext` fest. Die Oberfläche zeigt dafür eine freie Wiedergabe mit Fortschrittsbalken statt der Zeitpartitur.

### Hintergrund, Sperrbildschirm, Unterbrechungen

- **Sobald Ton läuft**, hält die aktive `.playback`-Session zusammen mit `UIBackgroundModes = audio` die Engine auch im Hintergrund und bei gesperrtem Bildschirm am Leben. Der Übergang ist vorab auf Host-Zeit geplant.
- **Warten vor dem Start (Stille):** Der Idle-Timer ist deaktiviert, solange der Cue `armed` oder `playing` ist. Beim Scharfschalten wird eine lokale Mitteilung zur Startzeit angefragt und geplant. Für Wartezeiten ≤ 25 s wird zusätzlich ein `beginBackgroundTask` angefordert. Wird die App während der Stille suspendiert, startet der Ton nicht heimlich im Hintergrund; beim Zurückkehren plant die App aus der aktuellen Wanduhr neu (Einstieg ins laufende Intro/den Song oder „Zielpunkt vorbei“).
- **Suspendierungserkennung:** Der 200-ms-Ticker und `handleForeground()` (bei `scenePhase == .active`) erkennen eine Lücke von mehr als 1,5 s zwischen zwei Ticks. Dann wird die Wiedergabe aus der aktuellen Uhrzeit neu geplant bzw. ein verpasster Zeitpunkt gemeldet.
- **Unterbrechung (z. B. Anruf):** `AVAudioSession.interruptionNotification` pausiert die Engine und setzt den Status auf „Unterbrochen“. Endet die Unterbrechung mit `.shouldResume`, wird aus der Wanduhr neu geplant; ohne Resume oder nach einem verpassten Zielpunkt wird ehrlich „Zielpunkt vorbei“ gemeldet. `AVAudioEngineConfigurationChange` und `mediaServicesWereReset` führen ebenfalls zu einem Resync.
- **Sperrbildschirm:** `MPNowPlayingInfoCenter` zeigt Titel, Rolle, Cue-Titel, Dauer und Fortschritt. Von den Fernbedienungsbefehlen ist nur **Stoppen** aktiv; Play/Pause/Spulen sind deaktiviert, weil Pausieren den Zieltreffer zerstören würde.
- **App beendet:** Eine laufende Wiedergabe wird nach einem Neustart nicht automatisch fortgesetzt. Der gespeicherte Cue erscheint je nach Uhrzeit als „Bereit“, „Zielpunkt vorbei“ oder „Beendet“.

### Datenhaltung

- `Application Support/NewYearMusic/state.json` (atomar geschrieben) mit `tracks`, `cues`, `activeCueID`.
- Audiodateien unter `Application Support/NewYearMusic/Audio/<uuid>.<endung>`; die JSON-Datei enthält nur Metadaten und den relativen Pfad.
- Beim Import: sicherheitsbezogener Zugriff (`startAccessingSecurityScopedResource`), Größen-/Dauerprüfung, Kopie in den App-Ordner, Analyse mit `AVAudioFile` in 32k-Blöcken (Dauer, Samplerate, Kanäle, 240 Peaks).
- Ein Song kann nur gelöscht werden, wenn ihn kein Cue verwendet. Das Speichern eines Cues macht ihn aktiv und stoppt eine laufende Wiedergabe; Löschen des aktiven Cues stoppt sie ebenfalls.
- Ist `state.json` beschädigt, bleibt sie unangetastet, bis der Nutzer einen Cue speichert oder einen Song importiert; die Bibliothek startet leer mit einem Hinweis.

## Oberfläche

- **TabView** mit „Bühne“ und „Bibliothek“, jeweils `NavigationStack` mit großem Titel.
- **Bühne:** dunkle Bühnenkarte in Tintenblau (`#0C1B2A`, unabhängig vom Erscheinungsbild) mit Status-Chip, Zielzeit, großem Countdown (SF Rounded, monospaced, `@ScaledMetric`), Rollenzeile („Jetzt läuft“ / „Als Nächstes“), Zeitpartitur und Aktionen. Darunter der native „Ablauf“ mit Start, Zielpunkt und Ende; die aktuelle Zeile ist allein farbig markiert. Ohne Cue: Einstieg mit „Ersten Cue anlegen“, „Beispiel-Cue laden“ und Kurzerklärung.
- **Zeitpartitur (`CueTimelineView`):** Canvas mit Blöcken für Intro/Song/Outro, gleichmäßigen Taktstrichen, kupfernem Taktstrich plus Probenzeichen „ZIEL“ und limettenem Jetzt-Zeiger. VoiceOver liest eine vollständige Beschreibung.
- **Editor:** `Form`-Sheet mit Titel, segmented Picker, Songzeilen (öffnen `TrackPickerView`), `WaveformPicker` (Canvas, Drag, ±1 s, VoiceOver-adjustable) und `DatePicker` mit Schnellwahl-Chips. Die berechnete Startzeit erscheint sofort; „Cue speichern“ ist bei ungültiger Eingabe deaktiviert und nennt den Grund.
- **Bibliothek:** `List` mit Cues (Aktivieren, Wischen/Kontextmenü für Bearbeiten, Duplizieren, Löschen) und Songs (Dauer, Demo-Markierung, verwendende Cues; Löschen nur unbenutzt). Import über Toolbar.
- **Farben:** Bühnenkarte fest `#0C1B2A`, Papier `#F1F0E8`, Kupfer `#FF6B3D`, Limette `#C9F26B` (nur scharf/live). Außerhalb der Karte semantische Systemfarben; Akzent `AccentColor` mit Hell `#C8401C` und Dunkel `#FF6B45`. Status wird immer durch Text + Symbol transportiert.
- **Barrierearmut:** Dynamic Type (Systemtextstile, `@ScaledMetric` für die große Anzeige), 44-pt-Ziele, VoiceOver-Werte für Countdown, Partitur und Wellenform, Dark/Light-Modus. Eigene Dauer-Animationen gibt es nicht; Systemtransitions bleiben erhalten (Reduce Motion wird respektiert).
- **Geräte:** nur iPhone (`TARGETED_DEVICE_FAMILY = 1`), Hochformat. Kein iPad-Layout, keine Mac-/Vision-Variante.

## App-Icon und Demo-Musik

- **AppIcon:** `Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png`, 1024×1024, RGB ohne Alpha, erzeugt von `tools/generate_icon.py` (Tintenblau, Notenlinien, helle Linie, kupferner Punkt mit kleinem Kern, kupferner Taktstrich mit Probenzeichen-Kästchen, kein Text, keine Fremdassets).
- **Demo-Musik:** `night-signal.mp3` (24,03 s, Intro) und `first-light.mp3` (30,04 s, Outro) wurden mit `tools/generate_demo_audio.py` (synthetisiert, keine Samples) erzeugt und mit ffmpeg (160 kbit/s MP3, Titel-/Künstlermetadaten) kodiert. Sie werden als flache Bundle-Ressourcen eingebunden und beim Laden des Demo-Cues in den App-Ordner kopiert.

## Was in dieser Cloud nicht geprüft werden konnte

Diese Umgebung ist Linux ohne Xcode, ohne iOS-SDK und ohne Swift-Compiler. Daher gilt ehrlich:

- **Nicht kompiliert, nicht gebaut, nicht im Simulator gestartet.** SwiftUI-Layout, Dynamic Type, Dark/Light-Modus, der tatsächliche App-Icon-Zuschnitt und alle Laufzeitpfade sind ungeprüft.
- **Nicht akustisch getestet:** Host-Zeit-Scheduling, Latenzausgleich, Intro→Outro-Übergang, Hintergrundwiedergabe, Sperrbildschirm-Steuerung, Unterbrechungen und lokale Mitteilungen wurden nur anhand der APIs und des Plans entworfen.
- **Unit-Tests geschrieben, aber nicht ausgeführt:** `NewYearMusicTests/CuePlannerTests.swift` ist nicht gelaufen. Die Logik wurde manuell gegen die Testfälle geprüft; Tippfehler oder Compilerfehler in Swift sind trotz sorgfältiger Durchsicht möglich.
- **Xcode-Projekt:** `project.pbxproj` wurde per Python erzeugt und statisch validiert (Referenzen, Build-Phasen, Gruppen, Settings, Scheme, Info.plist, Assets). Ein Öffnen in Xcode ist offen. Falls Xcode eine Kleinigkeit am generierten Projekt beanstandet, lässt es sich mit `python3 tools/generate_xcodeproj.py` reproduzierbar neu erzeugen.
- **Bekannte Entwurfsgrenzen:** Die Suspendierungserkennung basiert auf einer 1,5-s-Lücke im Ticker; wenn iOS den Ticker im Hintergrund trotz laufenden Audios länger als 1,5 s verzögert, kann es beim Zurückkehren zu einem unnötigen Resync kommen. Nach einem verpassten Zielpunkt gibt es bewusst keinen automatischen Start. „Im Takt fortsetzen“ ist nur innerhalb der Outro-Dauer verfügbar.

## Nächste Schritte auf einem Mac

1. Projekt in Xcode öffnen, Team wählen, Simulator starten, `⌘U` für die Unit-Tests.
2. Demo-Cue laden, Scharf schalten und den Übergang bei gesperrtem Bildschirm sowie im Hintergrund auf einem echten Gerät prüfen.
3. Unterbrechung (Anruf/Control Center), Dateiimport aus „Dateien“/iCloud Drive, großen Dynamic-Type-Wert, Dark/Light und VoiceOver prüfen.
4. Latenz auf dem Zielgerät hören (Drop auf die Sekunde) und bei Bedarf `CuePlanner.defaultLead` bzw. die Latenzmessung nachjustieren.
