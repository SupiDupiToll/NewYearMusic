# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

## Stack

delegated: Web-App mit React 19, TypeScript und Vite (statisch, lokale Daten in IndexedDB, Web Audio API); native iOS-App mit SwiftUI (iOS 17+) und AVFoundation. Die App-Oberflächen werden code-first gebaut; es gibt keine Bild-Generierung für App-Screens.

## Users

Menschen, die einen bestimmten Musikmoment genau zur richtigen Uhrzeit brauchen: Gastgeber:innen (z. B. Silvester, Geburtstag, Überraschung), Hobby-DJs und Radio-Macher:innen, Lehrkräfte, Trainer:innen oder Bühnenakteure. Sie bereiten den Moment oft unter Zeitdruck vor und bedienen die App in gedimmtem Licht am Laptop oder am iPhone.

## Product Purpose

„NYM“ (NewYearMusic) legt eine oder zwei lokale Audiodateien so auf einen frei wählbaren Zeitpunkt, dass ein gewählter Moment im Song – etwa der Drop – genau dann erklingt. Alternativ läuft ein Intro genau bis zum Zeitpunkt und ein Outro startet im selben Augenblick. Die App berechnet Start- und Einstiegszeiten selbst, zeigt einen klaren Countdown und sagt jederzeit, welcher Song gerade läuft.

## Positioning

Die App denkt vom Zielpunkt rückwärts: Nicht „Play drücken und hoffen“ und nicht nur ein Timer, sondern eine präzise, aus der Wanduhr abgeleitete Cue-Planung mit Latenzausgleich, automatischem Einstieg bei späterem Öffnen und ehrlicher Behandlung eines verpassten Zeitpunkts. Das funktioniert für jedes Datum und jede Uhrzeit, nicht nur für Silvester.

## Operating Context

Vorbereitung und Betrieb zu Hause, im Studio, auf einer Feier oder unterwegs. Die Web-App läuft im Browser und speichert alles lokal; sie braucht geöffneten Bildschirm für zuverlässige Wiedergabe. Die iOS-App spielt mit aktiver Audio-Session im Hintergrund weiter und erinnert per lokaler Mitteilung an den Start, wenn die App vorher verlassen wird. Häufige Fälle: Song + Zielmarke, Intro + Outro, Öffnen kurz vor oder nach dem Zielpunkt, Ändern des Zeitpunkts.

## Capabilities and Constraints

- Ein Song mit frei wählbarer Zielmarke (Wellenform, Drag, Feinjustierung) oder zwei Songs (Intro endet zum Zeitpunkt, Outro beginnt zum Zeitpunkt).
- Frei wählbarer Zeitpunkt mit lokaler Zeitzone; Schnellwahl-Chips sind nur Abkürzungen.
- Zielmarke im Einzelsong: 0 ≤ Marke < Dauer; Dateigrenzen 50 MB und 20 Minuten.
- Lokale Dateien, kein Konto, kein Server, keine Telemetrie. Web: IndexedDB; iOS: JSON + Dateien in Application Support.
- Korrektes Verhalten bei zu spätem Öffnen: kein automatischer Start; klare Optionen „ab Zielmarke/von vorn“ bzw. „Outro von vorn/im Takt fortsetzen“.
- Ehrliche Grenzen: Browser können Hintergrund-Audio bei gesperrtem Mobilgerät anhalten; die App erklärt das und gleicht beim Zurückkehren ab.
- Demo-Musik ist selbst synthetisiert und als Demo gekennzeichnet.

## Brand Commitments

Name: „NYM“ (NewYearMusic). Deutschsprachige Oberfläche, Du-Form, kurze direkte Handlungslabels. Keine erfundenen Erfolgszahlen, Bewertungen oder Prominenz.

## Evidence on Hand

- Keine Nutzerfotos, Presse oder Kundenstimmen vorhanden; solche Inhalte dürfen nicht erfunden werden.
- Eigene Demo-Tracks (Intro und Outro) werden für die App synthetisiert und in beiden Apps gebündelt.
- Schriftarten mit OFL-Lizenz werden selbst gehostet.

## Product Principles

1. Der Zeitpunkt ist Gesetz: Jede Anzeige und jeder Ton folgt derselben Zeitrechnung.
2. Ehrlichkeit vor Show: Ein verpasster Moment wird nicht als gehaltener Zieltreffer verkauft.
3. Zwei Schritte bis zum Cue: Song wählen, Zeitpunkt setzen, scharf schalten.
4. Ruhe im Betrieb: Große Ablesbarkeit, klare aktive Rolle, keine Ablenkung kurz vor dem Ziel.
5. Lokal und besitzbar: Dateien und Einstellungen bleiben bei den Nutzer:innen.

## Accessibility & Inclusion

Tastaturbedienung und sichtbare Fokusringe im Web; 44-pt-Ziele, Dynamic Type, VoiceOver-Labels, Dark/Light-Modus und Reduce Motion unter iOS; Kontraste mindestens WCAG AA; Status immer als Text plus Farbe/Symbol, nie nur farblich.
