import SwiftUI

enum AppTab: Hashable {
    case stage
    case library
}

struct RootView: View {
    @Environment(CueStore.self) private var store
    @Environment(PlaybackEngine.self) private var engine
    @Environment(\.scenePhase) private var scenePhase

    @State private var selectedTab: AppTab = .stage
    @State private var editorContext: CueEditorContext?

    var body: some View {
        TabView(selection: $selectedTab) {
            StageView(editorContext: $editorContext)
                .tabItem {
                    Label("Bühne", systemImage: "metronome")
                }
                .tag(AppTab.stage)

            LibraryView(selectedTab: $selectedTab, editorContext: $editorContext)
                .tabItem {
                    Label("Bibliothek", systemImage: "music.note.list")
                }
                .tag(AppTab.library)
        }
        .tint(Color.signal)
        .sheet(item: $editorContext) { context in
            CueEditorView(context: context)
                .environment(store)
                .environment(engine)
        }
        .onChange(of: scenePhase) { _, newPhase in
            if newPhase == .active {
                engine.handleForeground()
            }
        }
    }
}
