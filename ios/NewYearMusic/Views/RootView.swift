import SwiftUI

enum AppTab: Hashable {
    case stage
    case library
}

struct RootView: View {
    @Environment(CueStore.self) private var store
    @Environment(PlaybackEngine.self) private var engine
    @Environment(\.scenePhase) private var scenePhase

    @AppStorage("hasCompletedOnboarding") private var hasCompletedOnboarding = false
    @State private var selectedTab: AppTab = .stage
    @State private var editorContext: CueEditorContext?
    @State private var showOnboarding = false

    var body: some View {
        TabView(selection: $selectedTab) {
            StageView(editorContext: $editorContext, onOpenGuide: { showOnboarding = true })
                .tabItem {
                    Label("Stage", systemImage: "metronome")
                }
                .tag(AppTab.stage)

            LibraryView(selectedTab: $selectedTab, editorContext: $editorContext)
                .tabItem {
                    Label("Library", systemImage: "music.note.list")
                }
                .tag(AppTab.library)
        }
        .tint(Color.signal)
        .sheet(item: $editorContext) { context in
            CueEditorView(context: context)
                .environment(store)
                .environment(engine)
        }
        .fullScreenCover(isPresented: $showOnboarding) {
            OnboardingView(allowsDismiss: hasCompletedOnboarding) {
                hasCompletedOnboarding = true
                showOnboarding = false
                selectedTab = .stage
            }
            .environment(store)
            .environment(engine)
        }
        .onAppear {
            if !hasCompletedOnboarding && store.cues.isEmpty {
                showOnboarding = true
            }
        }
        .onChange(of: scenePhase) { _, newPhase in
            if newPhase == .active {
                engine.handleForeground()
            }
        }
    }
}
