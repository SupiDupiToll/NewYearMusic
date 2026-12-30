import SwiftUI

@main
@MainActor
struct PunktlandungApp: App {
    @State private var store: CueStore
    @State private var engine: PlaybackEngine

    init() {
        let engine = PlaybackEngine()
        let store = CueStore()
        store.playbackEngine = engine
        _engine = State(initialValue: engine)
        _store = State(initialValue: store)
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(store)
                .environment(engine)
        }
    }
}
