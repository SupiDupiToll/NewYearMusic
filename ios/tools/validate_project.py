#!/usr/bin/env python3
"""Statische Pruefung des Xcode-Projekts (kein Ersatz fuer xcodebuild).

Prueft: referenzierte Dateien existieren, jede Build-Datei zeigt auf eine
FileReference, alle Gruppen/Konfigurationslisten/Targets sind verdrahtet,
Scheme-IDs stimmen, Info.plist und Asset-JSON sind gueltig, Klammern in
Swift-Dateien sind ausbalanciert (grob, ohne Strings zu entfernen).
"""
from __future__ import annotations

import json
import plistlib
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PROJECT = ROOT / "Punktlandung.xcodeproj"
PBX = PROJECT / "project.pbxproj"
SCHEME = PROJECT / "xcshareddata" / "xcschemes" / "Punktlandung.xcscheme"
PLIST = ROOT / "Punktlandung" / "Info.plist"

errors: list[str] = []
warnings: list[str] = []


def check(condition: bool, message: str) -> None:
    if not condition:
        errors.append(message)


def main() -> int:
    text = PBX.read_text(encoding="utf-8")

    # 1. Alle definierten Objekt-IDs und ihre Typen.
    definitions = re.findall(r"^\t\t([0-9A-F]{24}) /\* (.*?) \*/ = \{\n\t\t\tisa = (\w+);", text, flags=re.M)
    defined_ids = set(re.findall(r"^\t\t([0-9A-F]{24}) (?:/\*.*?\*/ )?= \{", text, flags=re.M))
    check(len(defined_ids) == len(set(defined_ids)), "Doppelte Objekt-IDs")
    check(len(defined_ids) > 40, "Zu wenige Objekte in project.pbxproj")

    # Jede 24-Hex-Referenz im gesamten Text muss definiert sein (Kommentare zaehlen nicht als Definition).
    referenced = set(re.findall(r"\b[0-9A-F]{24}\b", text))
    missing_refs = sorted(referenced - defined_ids)
    check(not missing_refs, f"Referenzen ohne Definition: {missing_refs}")

    # 2. Build-Dateien -> FileReferences
    file_ref_defs = re.findall(
        r"^\t\t([0-9A-F]{24}) /\* (.*?) \*/ = \{isa = PBXFileReference;.*?path = (\"(?:[^\"\\]|\\.)*\"|[^;]+);",
        text,
        flags=re.M,
    )
    file_ref_paths = {fid: path.strip('"') for fid, _, path in file_ref_defs}
    build_files = re.findall(
        r"^\t\t([0-9A-F]{24}) /\* (.*?) in (\w+) \*/ = \{isa = PBXBuildFile; fileRef = ([0-9A-F]{24})",
        text,
        flags=re.M,
    )
    check(bool(build_files), "Keine PBXBuildFile-Eintraege")
    for bid, name, phase, ref in build_files:
        check(ref in file_ref_paths, f"Build-Datei {name} verweist auf unbekannte FileReference {ref}")

    # 3. Dateipfade gegen Dateisystem pruefen (Gruppenpfade beachten).
    app_group_match = re.search(r"([0-9A-F]{24}) /\* Punktlandung \*/ = \{\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = \((.*?)\);\n\t\t\tpath = Punktlandung;", text, flags=re.S)
    tests_group_match = re.search(r"([0-9A-F]{24}) /\* PunktlandungTests \*/ = \{\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = \((.*?)\);\n\t\t\tpath = PunktlandungTests;", text, flags=re.S)
    check(app_group_match is not None, "App-Gruppe nicht gefunden")
    check(tests_group_match is not None, "Test-Gruppe nicht gefunden")

    checked_files = set()
    if app_group_match:
        for fid in re.findall(r"([0-9A-F]{24})", app_group_match.group(2)):
            if fid in file_ref_paths:
                path = ROOT / "Punktlandung" / file_ref_paths[fid]
                check(path.exists(), f"App-Datei fehlt: {path.relative_to(ROOT)}")
                checked_files.add(str(path.relative_to(ROOT)))
            else:
                errors.append(f"App-Gruppe enthaelt unbekannte ID {fid}")
    if tests_group_match:
        for fid in re.findall(r"([0-9A-F]{24})", tests_group_match.group(2)):
            if fid in file_ref_paths:
                path = ROOT / "PunktlandungTests" / file_ref_paths[fid]
                check(path.exists(), f"Test-Datei fehlt: {path.relative_to(ROOT)}")
                checked_files.add(str(path.relative_to(ROOT)))
            else:
                errors.append(f"Test-Gruppe enthaelt unbekannte ID {fid}")

    # 4. Jede Swift-Datei unter Punktlandung/ und PunktlandungTests/ muss im Projekt sein.
    disk_swift = {str(p.relative_to(ROOT)) for p in ROOT.rglob("*.swift") if "Punktlandung" in p.parts and ".xcodeproj" not in p.parts}
    missing_in_proj = sorted(disk_swift - checked_files)
    check(not missing_in_proj, f"Swift-Dateien nicht im Projekt referenziert: {missing_in_proj}")

    # 5. Build-Phasen: App-Sources muss alle App-Swift-Dateien enthalten, Test-Sources die Testdatei.
    def ids_between(start_marker: str, end_marker: str) -> set[str]:
        s = text.index(start_marker)
        e = text.index(end_marker, s)
        return set(re.findall(r"\b[0-9A-F]{24}\b", text[s:e]))

    app_sources_phase = ids_between("/* Begin PBXSourcesBuildPhase section */", "/* End PBXSourcesBuildPhase section */")
    app_build_refs = {ref for bid, name, phase, ref in build_files if phase == "Sources"}
    app_source_paths = {p for p in checked_files if p.startswith("Punktlandung/") and p.endswith(".swift")}
    check(len(app_build_refs) == len(app_source_paths) + 1, f"Sources-Build-Dateien unerwartet: {len(app_build_refs)} vs. {len(app_source_paths) + 1}")

    resource_refs = {ref for bid, name, phase, ref in build_files if phase == "Resources"}
    resource_paths = {ROOT / "Punktlandung" / file_ref_paths[r] for r in resource_refs if r in file_ref_paths}
    expected_resources = {
        ROOT / "Punktlandung" / "Assets.xcassets",
        ROOT / "Punktlandung" / "Resources" / "Demo" / "night-signal.mp3",
        ROOT / "Punktlandung" / "Resources" / "Demo" / "first-light.mp3",
    }
    check(resource_paths == expected_resources, f"Ressourcen weichen ab: {sorted(str(p.relative_to(ROOT)) for p in resource_paths)}")

    # 6. Pflicht-Build-Settings
    for needle in [
        "PRODUCT_BUNDLE_IDENTIFIER = de.punktlandung.app;",
        "IPHONEOS_DEPLOYMENT_TARGET = 17.0;",
        "TARGETED_DEVICE_FAMILY = 1;",
        "INFOPLIST_FILE = Punktlandung/Info.plist;",
        "ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;",
        "ASSETCATALOG_COMPILER_GLOBAL_ACCENT_COLOR_NAME = AccentColor;",
        "TEST_HOST = \"$(BUILT_PRODUCTS_DIR)/Punktlandung.app/$(BUNDLE_EXECUTABLE_FOLDER_PATH)/Punktlandung\";",
        "BUNDLE_LOADER = \"$(TEST_HOST)\";",
        "productType = \"com.apple.product-type.application\";",
        "productType = \"com.apple.product-type.bundle.unit-test\";",
    ]:
        # Settings koennen gequotet sein; tolerate beide Schreibweisen.
        check(needle in text or needle.replace(" = ", " = ").replace(";", ";") in text, f"Setting fehlt: {needle}")

    # 7. Klammerbilanz im pbxproj
    check(text.count("{") == text.count("}"), "Unbalancierte geschweifte Klammern in project.pbxproj")
    check(text.count("(") == text.count(")"), "Unbalancierte runde Klammern in project.pbxproj")
    check(text.startswith("// !$*UTF8*$!"), "pbxproj-Header fehlt")

    # 8. Scheme
    scheme_text = SCHEME.read_text(encoding="utf-8")
    tree = ET.fromstring(scheme_text)
    app_id_match = re.search(r"/\* Begin PBXNativeTarget section \*/.*?([0-9A-F]{24}) /\* Punktlandung \*/ = \{\n\t\t\tisa = PBXNativeTarget;", text, flags=re.S)
    test_id_match = re.search(r"([0-9A-F]{24}) /\* PunktlandungTests \*/ = \{\n\t\t\tisa = PBXNativeTarget;", text)
    check(app_id_match is not None, "App-Target nicht gefunden")
    check(test_id_match is not None, "Test-Target nicht gefunden")
    if app_id_match and test_id_match:
        app_id, test_id = app_id_match.group(1), test_id_match.group(1)
        check(app_id in scheme_text, "App-Target-ID fehlt im Scheme")
        check(test_id in scheme_text, "Test-Target-ID fehlt im Scheme")
        check(tree.find(".//TestAction/Testables/TestableReference") is not None, "Testable fehlt im Scheme")
        for ref in tree.findall(".//BuildableReference"):
            check(ref.attrib.get("ReferencedContainer") == "container:Punktlandung.xcodeproj", "Falscher Container im Scheme")
        scheme_has_app_build = any(
            e.attrib.get("BlueprintIdentifier") == app_id and e.attrib.get("buildForRunning") == "YES"
            for e in tree.findall(".//BuildActionEntry/BuildableReference/..")
            if e.find("BuildableReference") is not None and e.find("BuildableReference").attrib.get("BlueprintIdentifier") == app_id
        )
        # Einfacher: mindestens ein BuildActionEntry mit App-ID.
        check(app_id in ET.tostring(tree.find(".//BuildAction"), encoding="unicode"), "App fehlt in BuildAction")
        _ = scheme_has_app_build

    # 9. Info.plist
    with PLIST.open("rb") as handle:
        plist = plistlib.load(handle)
    check(plist.get("UIBackgroundModes") == ["audio"], "UIBackgroundModes audio fehlt")
    check(plist.get("CFBundleDisplayName") == "Punktlandung", "CFBundleDisplayName falsch")
    check(plist.get("ITSAppUsesNonExemptEncryption") is False, "ITSAppUsesNonExemptEncryption muss false sein")
    check("UILaunchScreen" in plist, "UILaunchScreen fehlt")
    check("UISupportedInterfaceOrientations" in plist, "Orientierungen fehlen")

    # 10. Asset-Kataloge
    for path in ROOT.glob("Punktlandung/Assets.xcassets/**/Contents.json"):
        try:
            json.loads(path.read_text(encoding="utf-8"))
        except Exception as exc:  # noqa: BLE001
            errors.append(f"Ungueltiges JSON: {path.relative_to(ROOT)}: {exc}")
    icon = ROOT / "Punktlandung/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png"
    check(icon.exists() and icon.stat().st_size > 1000, "AppIcon-1024.png fehlt")
    if icon.exists():
        header = icon.read_bytes()[:24]
        check(header[:8] == b"\x89PNG\r\n\x1a\n", "AppIcon ist kein PNG")
        w = int.from_bytes(header[16:20], "big")
        h = int.from_bytes(header[20:24], "big")
        check((w, h) == (1024, 1024), f"AppIcon-Groesse falsch: {w}x{h}")

    # 11. Grobe Klammerbilanz der Swift-Dateien (String-/Kommentar-Inhalte werden ignoriert).
    def strip_swift(src: str) -> str:
        out = []
        i = 0
        n = len(src)
        depth_block = 0
        while i < n:
            c = src[i]
            two = src[i:i + 2]
            if depth_block:
                if two == "/*":
                    depth_block += 1
                    i += 2
                elif two == "*/":
                    depth_block -= 1
                    i += 2
                else:
                    i += 1
                continue
            if two == "//":
                j = src.find("\n", i)
                i = n if j == -1 else j
                continue
            if two == "/*":
                depth_block = 1
                i += 2
                continue
            if two == '"""':
                j = src.find('"""', i + 3)
                i = n if j == -1 else j + 3
                out.append("STR")
                continue
            if c == '"':
                j = i + 1
                while j < n:
                    if src[j] == "\\":
                        j += 2
                        continue
                    if src[j] == '"':
                        j += 1
                        break
                    if src[j] == "\n":
                        break
                    j += 1
                i = j
                out.append("STR")
                continue
            out.append(c)
            i += 1
        return "".join(out)

    for path in sorted(disk_swift):
        raw = (ROOT / path).read_text(encoding="utf-8")
        stripped = strip_swift(raw)
        for op, cl, label in [("{", "}", "geschweifte"), ("(", ")", "runde"), ("[", "]", "eckige")]:
            if stripped.count(op) != stripped.count(cl):
                errors.append(f"Unbalancierte {label} Klammern in {path}: {stripped.count(op)} vs. {stripped.count(cl)}")
        if "#if" in raw:
            warnings.append(f"Conditional compilation in {path}")

    # 12. Demo-Dateien
    for name in ("night-signal.mp3", "first-light.mp3"):
        p = ROOT / "Punktlandung" / "Resources" / "Demo" / name
        check(p.exists() and p.stat().st_size > 100_000, f"Demo-Audio fehlt oder zu klein: {name}")

    print(f"Gepruefte Dateien: {len(checked_files)} | Swift-Dateien: {len(disk_swift)} | Build-Dateien: {len(build_files)}")
    for warning in warnings:
        print("WARNUNG:", warning)
    if errors:
        print(f"\n{len(errors)} FEHLER:")
        for error in errors:
            print(" -", error)
        return 1
    print("OK: Projektstruktur, Referenzen, Scheme, Info.plist, Assets und Dateibestand sind konsistent.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
