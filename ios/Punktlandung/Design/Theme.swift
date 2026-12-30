import SwiftUI

// MARK: - Farben

extension Color {
    /// Akzent aus dem Asset-Katalog: hell #C8401C, dunkel #FF6B45.
    static let signal = Color("AccentColor")

    // Feste Farben der Bühnenkarte (unabhängig von Light/Dark Mode).
    static let stageInk = Color(red: 12.0 / 255.0, green: 27.0 / 255.0, blue: 42.0 / 255.0)      // #0C1B2A
    static let stageRaised = Color(red: 22.0 / 255.0, green: 45.0 / 255.0, blue: 66.0 / 255.0)  // #162D42
    static let stagePaper = Color(red: 241.0 / 255.0, green: 240.0 / 255.0, blue: 232.0 / 255.0) // #F1F0E8
    static let stageMuted = Color(red: 241.0 / 255.0, green: 240.0 / 255.0, blue: 232.0 / 255.0).opacity(0.68)
    static let stageHairline = Color(red: 241.0 / 255.0, green: 240.0 / 255.0, blue: 232.0 / 255.0).opacity(0.12)
    static let copper = Color(red: 255.0 / 255.0, green: 107.0 / 255.0, blue: 61.0 / 255.0)     // #FF6B3D
    static let lime = Color(red: 201.0 / 255.0, green: 242.0 / 255.0, blue: 107.0 / 255.0)      // #C9F26B
    static let inkOnPaper = Color(red: 17.0 / 255.0, green: 21.0 / 255.0, blue: 27.0 / 255.0)   // #11151B
}

enum StageMetrics {
    static let cardRadius: CGFloat = 28
    static let cardPadding: CGFloat = 20
    static let controlRadius: CGFloat = 14
}

// MARK: - Knöpfe

/// Großflächiger Knopf auf der dunklen Bühnenkarte. Mindesthöhe 52 pt.
struct StageButtonStyle: ButtonStyle {
    enum Kind {
        case primary
        case secondary
        case quiet
    }

    let kind: Kind
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(.headline, design: .default, weight: .semibold))
            .multilineTextAlignment(.center)
            .foregroundStyle(foreground)
            .padding(.horizontal, 18)
            .padding(.vertical, 12)
            .frame(maxWidth: .infinity, minHeight: 52)
            .background(background)
            .overlay(
                RoundedRectangle(cornerRadius: StageMetrics.controlRadius, style: .continuous)
                    .stroke(strokeColor, lineWidth: kind == .secondary ? 1 : 0)
            )
            .clipShape(RoundedRectangle(cornerRadius: StageMetrics.controlRadius, style: .continuous))
            .opacity(isEnabled ? (configuration.isPressed ? 0.82 : 1) : 0.45)
            .contentShape(Rectangle())
    }

    private var foreground: Color {
        switch kind {
        case .primary: return .inkOnPaper
        case .secondary, .quiet: return .stagePaper
        }
    }

    private var background: Color {
        switch kind {
        case .primary: return .copper
        case .secondary: return .stagePaper.opacity(0.10)
        case .quiet: return .clear
        }
    }

    private var strokeColor: Color {
        switch kind {
        case .secondary: return .stagePaper.opacity(0.26)
        default: return .clear
        }
    }
}

/// Kleiner Schnellwahl-Chip im hellen Cue-Sheet (44 pt Zielhöhe).
struct QuickChipStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(Color.signal)
            .padding(.horizontal, 14)
            .frame(minHeight: 44)
            .background(
                Capsule(style: .continuous)
                    .fill(Color.signal.opacity(configuration.isPressed ? 0.22 : 0.11))
            )
            .opacity(isEnabled ? 1 : 0.45)
            .contentShape(Capsule(style: .continuous))
    }
}

// MARK: - Status-Chip auf der Bühne

struct StageChip: View {
    enum Tone {
        case neutral
        case armed
        case live
        case done
    }

    let text: String
    let systemImage: String
    let tone: Tone

    var body: some View {
        Label(text, systemImage: systemImage)
            .font(.footnote.weight(.semibold))
            .foregroundStyle(foreground)
            .padding(.horizontal, 11)
            .frame(minHeight: 30)
            .background(Capsule(style: .continuous).fill(background))
            .accessibilityElement(children: .combine)
    }

    private var foreground: Color {
        switch tone {
        case .neutral, .done: return .stagePaper
        case .armed: return .inkOnPaper
        case .live: return .inkOnPaper
        }
    }

    private var background: Color {
        switch tone {
        case .neutral: return .stagePaper.opacity(0.12)
        case .done: return .stagePaper.opacity(0.18)
        case .armed: return .lime
        case .live: return .copper
        }
    }
}

// MARK: - Rollen-Marke (Probenzeichen)

struct RoleTag: View {
    let role: CueRole
    var highlighted: Bool = false

    var body: some View {
        Text(role.label)
            .font(.caption.weight(.bold))
            .foregroundStyle(highlighted ? Color.inkOnPaper : Color.stagePaper)
            .padding(.horizontal, 9)
            .frame(minHeight: 24)
            .background(
                RoundedRectangle(cornerRadius: 6, style: .continuous)
                    .fill(highlighted ? Color.copper : Color.stagePaper.opacity(0.14))
            )
    }
}

// MARK: - Hinweisbanner außerhalb der Bühne

struct PlaybackMessageBanner: View {
    let message: PlaybackMessage

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: iconName)
                .font(.body.weight(.semibold))
                .foregroundStyle(tint)
                .accessibilityHidden(true)
            Text(message.text)
                .font(.subheadline)
                .foregroundStyle(.primary)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .padding(14)
        .background(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .fill(Color(.secondarySystemGroupedBackground))
        )
        .accessibilityElement(children: .combine)
    }

    private var iconName: String {
        switch message.kind {
        case .info: return "info.circle.fill"
        case .warning: return "exclamationmark.triangle.fill"
        case .error: return "xmark.octagon.fill"
        }
    }

    private var tint: Color {
        switch message.kind {
        case .info: return .secondary
        case .warning: return .orange
        case .error: return .red
        }
    }
}

// MARK: - Abschnittsüberschrift außerhalb von Form/List

struct SectionTitle: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.title3.weight(.semibold))
            .foregroundStyle(.primary)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 4)
            .accessibilityAddTraits(.isHeader)
    }
}
