# Designsystem – „Zeitpartitur“

Punktlandung sieht aus wie eine Regiepartitur für einen einzigen musikalischen Moment: dunkle Bühne, helle Papierfläche für die Regie, ein kupferner Taktstrich für das Ziel.

## Welt und Haltung

- **THESIS:** Die Bühne ist eine lebendige Zeitpartitur. Der Zielpunkt sitzt als schwerer Taktstrich in einer funktionalen Zeitachse; die Regie liegt daneben auf hellem Notenpapier. Keine Dashboard-Kartenstapel, keine dekorativen Ringe, keine Timer-App mit einem Knopf.
- **STORY:** Zielzeit und Status sind sofort ablesbar. Die große Ziffernreihe zählt auf den Zielpunkt herunter. Die Zeitleiste zeigt Start, Ziel und Ende mit Rollenblöcken; ein Limette-Zeiger „Jetzt“ läuft auf den kupfernen Taktstrich zu. Rechts werden Songs und Zeitpunkt gesetzt, die berechnete Startzeit erscheint sofort, danach wird scharfgeschaltet.
- **Haltung:** ruhig, präzise, direkt in der Du-Form. Der Ton ist die Hauptsache; die Oberfläche tritt im Betrieb zurück.

## Farbwelt

| Rolle | Web-Token | Wert | Bedeutung |
| --- | --- | --- | --- |
| Bühne | `--stage` | `#0C1B2A` | Tintenblau, trägt die gesamte Bühnen- und Bibliothekshälfte |
| Tiefe | `--stage-deep` | `#07131F` | unterste Kante, Verlauf |
| Bühnenfläche | `--stage-soft` | `#13293E` | erhöhte Flächen, Zeitleisten-Rahmen |
| Block | `--stage-block` | `#254B68` | Rollenblöcke in der Zeitpartitur |
| Papier | `--paper` | `#F1F0E8` | Cue-Sheet, Schrift auf Bühne, Toasts |
| Papier tief | `--paper-2` | `#E7E5DB` | Eingabefelder, Chips |
| Tinte | `--ink` | `#111820` | Text und Fokus auf Papier |
| Tinte weich | `--ink-soft` | `#52616C` | Hilfstexte, Meta auf Papier |
| Dunst | `--mist` / `--mist-dim` | `#A9B9C6` / `#8297A9` | Sekundärtext auf der Bühne |
| Kupfer | `--copper` | `#FF6B3D` | **nur** Zielpunkt, aktive Rolle, Hauptaktion |
| Limette | `--lime` | `#C9F26B` | **nur** scharfgeschaltet / live / „Jetzt“-Zeiger |
| Fehler | `--error-on-paper` / `--error-on-dark` | `#A32C16` / `#FF9A82` | Validierung und Fehlertexte |

Kupfer ist die eine Alarmfarbe für Ziel und Handlung. Limette ist ausschließlich dem Live-Zustand vorbehalten; sie taucht nie dekorativ auf. Status wird immer zusätzlich als Text und Punktform gezeigt, nie nur über Farbe.

Die iOS-App spiegelt die Welt mit festen Farben in `Design/Theme.swift` (`stageInk`, `stagePaper`, `copper`, `lime`, `inkOnPaper`) und einem Akzent-Asset (`AccentColor`: hell `#C8401C`, dunkel `#FF6B45`).

## Typografie

- **Display / Ziffern:** Bricolage Grotesque, variabel 400–800, selbst gehostet (`web/public/fonts/bricolage-grotesque-latin.woff2`). Countdown, Überschriften, Zeitblöcke, Buttons mit Gewicht.
- **UI / Fließtext:** Hanken Grotesk, variabel 400–700, selbst gehostet (`hanken-grotesk-latin.woff2`).
- **Zahlen:** immer `font-variant-numeric: tabular-nums`, damit Countdown und Zeiten nicht springen.
- **Skala (Web):** Countdown `clamp(4.2rem, 8.6vw, 8.8rem)` (Desktop bis ~117 px bei 1440 px), mobil `clamp(3.6rem, 12.4vw, 7.6rem)`; Sheet-Titel `1.55rem` (750); Bibliothekstitel `clamp(1.7rem, 2.6vw, 2.25rem)` (750); Fließtext `0.84–0.98rem`, Meta `0.76–0.82rem`.
- **Laufweite:** Überschriften `-0.02em` bis `-0.03em`; Kicker als kleine Versalien mit Sperrung.
- **iOS:** Systemschrift (SF) mit Dynamic Type; Countdown und Titel in `rounded`/Standard-Gewichten, damit die App sich nativ anfühlt. Schriften unter `web/public/fonts/` stehen unter SIL OFL (Lizenztexte liegen bei).

## Raster und Flächen

- **Masthead (72 px):** Wortmarke „Punktlandung“ mit Punkt-Linien-Zeichen, zentrierte Tab-Pille „Bühne / Bibliothek“ (mit Zähler), rechts Live-Uhr mit Limette-Punkt. Ab 961 px bleibt der Masthead oben stehen.
- **Arbeitsfläche:** zweispaltig `minmax(0, 1fr) clamp(390px, 31vw, 452px)`. Links die Bühne, rechts das Cue-Sheet bzw. die Songbibliothek.
- **Cue-Sheet ab 961 px:** klebt unter dem Masthead (`top: 72px`, Höhe `calc(100vh − 72px)`). Der Formularbereich scrollt intern; der Speichern-Bereich („Cue speichern“ + „Neuer Cue“) bleibt als feste Fußzeile mit Haarlinie immer sichtbar. Die Songbibliothek scrollt intern.
- **Stapelung ab 960 px:** Bühne oben, Sheet darunter; der Speichern-Bereich läuft wieder im normalen Fluss. Ab 700 px werden Zeitachse, Formulare und Cue-Liste einspaltig; ab 370 px werden Countdown und Status weiter verkleinert. Geprüfte Breiten: 1440×900, 1024×660, 390×844; kein horizontaler Überlauf ab 320 px.
- **Formensprache:** weiche Radien (14 px Karten, 999 px Pillen, 10–12 px Eingaben), Haarlinien statt Schatten, papierartige helle Fläche gegen die dunkle Bühne. Die berechnete Startkarte im Sheet trägt eine kupferne Kante als Taktstrich-Zitat.

## Kernkomponenten

- **Bühnenkopf:** „Zielpunkt“-Label, großes Datum, Uhrzeit mit Zeitzonen-Chip (z. B. „Berlin“), rechts Status-Chip (Punkt + Text).
- **Countdown:** vier Einheiten Tage / Std. / Min. / Sek. in Bricolage; bei verpasstem Ziel gedimmt mit Beschriftung „Zielpunkt verpasst · vor …“.
- **Jetzt-/Danach-Streifen:** zweispaltig mit senkrechter Haarlinie. Links der aktuelle Zustand („Noch nichts“, „Song Night Signal“ mit Rollen-Tag, „Freie Wiedergabe“), rechts der nächste Schritt („Zielpunkt 00:00 Uhr“, „Outro · First Light“, „Ende“).
- **Zeitpartitur (`Timeline`):** feste Skala mit Blöcken für Song bzw. Intro und Outro, Kupfer-Taktstrich mit „Ziel“-Kästchen (Probenzeichen), Start-/Ziel-/Endzeiten darunter, Rollen- und Titelzeile in den Blöcken. Im Live-Zustand ein Limette-Zeiger „Jetzt“; im Wartezustand eine gestrichelte Startmarke.
- **Cue-Sheet:** Titel, Modus-Umschalter („Ein Song“ / „Intro + Outro“), Song-Slots mit Auswahl, Datei-Import und Drag-&-Drop, Wellenform-Zielmarke mit Feinjustierung (±1 s, ±0,1 s), Datum/Uhrzeit, Schnellwahl-Chips, berechnete Startkarte, Validierungshinweise und Speichern-Fußzeile.
- **Wellenform-Picker:** 240 Peaks, bereits erreichte Balken in Papier, künftige in Blau; Kupfer-Marke mit Knubbel; Songlänge rechts; Präzisionsanzeige `m:ss,z`.
- **Songbibliothek:** Liste mit Wellenform-Glyphe, Titel, Demo-Tag, Dauer/Kanäle/Größe, Dateiname und Verwendungshinweis; Löschen nur, wenn kein Cue den Song nutzt. „Song hinzufügen“ oben.
- **Cue-Bibliothek:** Karten mit Zielzeit, Countdown bzw. „vorbei“-Status, Titel, Ablauf, Speicherzeit, Aktiv-Tag, Öffnen/Duplizieren/Löschen. Der aktive Cue ist kupfer umrandet und leicht kupfer hinterlegt.
- **Toast:** feste, helle Meldung mit Icon, Text und Schließen-Knopf; auf Mobil volle Breite mit 14 px Rand; Fehler in hellem Rot.

## Zustände und Rückmeldung

- **Scharfgeschaltet:** Status „Scharfgeschaltet“ in Limette, Knopf wird zu „Stoppen“, Hinweis „Wartet auf Start um … Der Ton beginnt automatisch. Bildschirm bleibt an.“
- **Läuft:** Status „Läuft“, Rolle als Kupfer-Tag („Intro“, „Song“, „Outro“), Position und nächstes Ereignis mit Restzeit; bei Zielerreichung wechselt die Beschriftung auf „Jetzt läuft · Ziel erreicht“ und der Countdown auf „Zielpunkt erreicht – das Outro läuft“ bzw. „Zielmarke erreicht – der Song läuft weiter“.
- **Vor dem Start:** Der Hinweis sagt klar, dass die App den Start erst nach dem Scharfschalten plant: „Nach dem Scharfschalten plant die App den Start selbst: 16:14:13 Uhr.“
- **Einstieg nötig:** Liegt der ideale Start schon zurück, Ziel aber noch bevor, wird der Knopf zu „Jetzt einsteigen“ und ein Hinweis nennt die verbleibende Restzeit; die Zielmarke bleibt exakt.
- **Zielpunkt vorbei:** Status „Zielpunkt vorbei“ in Kupfer-Outline, Countdown gedimmt, Lead „Der Zielpunkt lässt sich nicht nachholen.“ plus Einstiegsbuttons. Kein Auto-Start.
- **Beendet:** Status „Beendet“, Countdown-Beschriftung „Cue beendet“, Wiederholungsoptionen.
- **Unterbrochen / Fehler:** eigener Text, „Erneut scharf schalten“ bzw. „Erneut versuchen“.
- **Validierung:** Fehler erscheinen inline am Feld (Icon + Text, `role="alert"`, `aria-invalid`) und zusätzlich als Toast; ein Cue wird erst gespeichert, wenn Titel, Songs, Zielmarke und Zeitpunkt gültig sind.
- **Speichern:** „Gespeichert“-Pille im Kopf, deaktivierter Bestätigungsknopf und Notiz „Zuletzt gespeichert: …“; ungespeicherte Änderungen markieren „Ungespeichert“ und fragen beim Verwerfen nach.

## Bewegung

- Nur funktionale Übergänge: Toast gleitet 8 px herauf (220 ms), Hover-/Fokusfarben wechseln in 160 ms, der „Jetzt“-Zeiger und Countdown folgen der Uhr (200-ms-Takt).
- `prefers-reduced-motion: reduce` schaltet Animationen und Übergänge auf nahezu null.
- Keine Partikel, keine Schleifen, keine dekorative Bewegung während des Countdowns.

## Barrierefreiheit

- Sichtbare Fokusringe: Limette auf der Bühne, Tinte auf Papier (`:focus-visible`, 2 px, 2 px Offset).
- Alle Aktionen sind echte `button`/`input`/`select`-Elemente mit beschrifteten Rollen; Icon-only-Knöpfe haben `aria-label` und `title`.
- Interaktive Ziele sind mindestens 44 px hoch (Chips, Feinjustierung, Toast-Schließen, Tab-Pillen).
- Status wird über Text, Farbe und Punktform kommuniziert; Fehlermeldungen sind an die Felder gekoppelt.
- Der Countdown hat eine `role="timer"`-Beschriftung mit Tagen/Stunden/Minuten/Sekunden; die Live-Uhr eine lesbare `aria-label`.
- Kontraste: Papier auf Tintenblau und Tinte auf Papier erreichen WCAG AA für Fließtext; Kupfer wird für großen Text, Flächen und Aktionen eingesetzt, Fehlertöne sind dunkel auf Papier bzw. hell auf dunkel.
- iOS: 44-pt-Ziele, Dynamic Type, VoiceOver-Labels, Reduce Motion, Light/Dark-Modus.

## Geprüft und offen

- **Web:** visuell geprüft über Screenshots bei 1440×900 (leer, Demo geladen, scharfgeschaltet, Intro, Zielübergang, beendet, Einzel-Cue, zu spät, freie Wiedergabe, Bibliothek, Fehler) und 390×844 (Bühne, Sheet, Bibliothek, Toast). Dabei behoben: zu knappe Demo-Zeit, unter dem Falz liegender Speichern-Knopf, zu schmaler Toast auf Mobil, doppelte Fehlermeldung, überlaufender Songbibliothek-Kopf, Textumbruch in der Cue-Liste und ein doppelter Satzpunkt.
- **iOS:** Gestaltung ist in SwiftUI umgesetzt, konnte aber ohne Xcode nicht gebaut oder visuell geprüft werden. Ein Screenshot-Review auf dem Simulator steht aus.
