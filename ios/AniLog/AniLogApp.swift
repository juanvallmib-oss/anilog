import SwiftUI

@main
struct AniLogApp: App {
    @StateObject private var store = Store()

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(store)
        }
    }
}

struct ContentView: View {
    var body: some View {
        TabView {
            LibraryView()
                .tabItem { Label("Library", systemImage: "books.vertical") }
            RankingView()
                .tabItem { Label("Ranking", systemImage: "list.number") }
            SearchView()
                .tabItem { Label("Search", systemImage: "magnifyingglass") }
            SettingsView()
                .tabItem { Label("Settings", systemImage: "gearshape") }
        }
        .tint(.primary)
    }
}

// MARK: - Library

struct LibraryView: View {
    @EnvironmentObject var store: Store
    @State private var filter: Filter = .all
    @State private var sort: SortMode = .added

    enum Filter: String, CaseIterable, Identifiable {
        case all = "All", watching = "Watching", watched = "Watched", plan = "Plan"
        var id: String { rawValue }
        var status: WatchStatus? {
            switch self {
            case .all: return nil
            case .watching: return .watching
            case .watched: return .watched
            case .plan: return .plan
            }
        }
    }

    enum SortMode: String, CaseIterable, Identifiable {
        case added = "Recently added", mine = "My rating", imdb = "IMDb rating", title = "Title"
        var id: String { rawValue }
    }

    private var list: [LibraryItem] {
        var l = Array(store.items.values)
        if let s = filter.status { l = l.filter { $0.status == s } }
        func desc(_ a: Double?, _ b: Double?, _ x: LibraryItem, _ y: LibraryItem) -> Bool {
            switch (a, b) {
            case let (a?, b?) where a != b: return a > b
            case (nil, _?): return false
            case (_?, nil): return true
            default: return x.addedAt > y.addedAt
            }
        }
        switch sort {
        case .added: l.sort { $0.addedAt > $1.addedAt }
        case .mine: l.sort { desc($0.myRating.map(Double.init), $1.myRating.map(Double.init), $0, $1) }
        case .imdb: l.sort { desc(parseRating($0.imdbRating), parseRating($1.imdbRating), $0, $1) }
        case .title: l.sort { $0.title.localizedCaseInsensitiveCompare($1.title) == .orderedAscending }
        }
        return l
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                Picker("Filter", selection: $filter) {
                    ForEach(Filter.allCases) { Text($0.rawValue).tag($0) }
                }
                .pickerStyle(.segmented)
                .padding(.horizontal)
                .padding(.bottom, 8)

                if store.items.isEmpty {
                    MessageView(text: "Your library is empty. Use the Search tab to find an anime and add it.")
                    Spacer()
                } else if list.isEmpty {
                    MessageView(text: "Nothing in this list yet.")
                    Spacer()
                } else {
                    List(list) { item in
                        NavigationLink(value: item.id) { ItemRow(item: item) }
                    }
                    .listStyle(.plain)
                }
            }
            .navigationTitle("Library")
            .toolbar {
                ToolbarItem(placement: .navigationBarTrailing) {
                    Menu {
                        Picker("Sort", selection: $sort) {
                            ForEach(SortMode.allCases) { Text($0.rawValue).tag($0) }
                        }
                    } label: {
                        Image(systemName: "arrow.up.arrow.down")
                    }
                }
            }
            .navigationDestination(for: String.self) { TitleDetailView(id: $0) }
        }
    }
}

// MARK: - Ranking

struct RankingView: View {
    @EnvironmentObject var store: Store
    @State private var editMode: EditMode = .inactive
    @State private var confirmSort = false

    var body: some View {
        NavigationStack {
            Group {
                if store.rank.isEmpty {
                    VStack {
                        MessageView(text: "Mark titles as Watched and they’ll show up here so you can rank them.")
                        Spacer()
                    }
                } else {
                    List {
                        ForEach(Array(store.rank.enumerated()), id: \.element) { idx, id in
                            if let item = store.items[id] {
                                NavigationLink(value: id) {
                                    HStack(spacing: 12) {
                                        Text("\(idx + 1)")
                                            .font(.headline)
                                            .monospacedDigit()
                                            .foregroundColor(idx == 0 ? .star : .secondary)
                                            .frame(width: 28)
                                        PosterView(url: item.poster)
                                        VStack(alignment: .leading, spacing: 4) {
                                            Text(item.title).font(.headline).lineLimit(1)
                                            ScoresLine(imdb: parseRating(item.imdbRating), mine: item.myRating)
                                        }
                                    }
                                }
                            }
                        }
                        .onMove { store.moveRank(from: $0, to: $1) }
                    }
                    .listStyle(.plain)
                    .environment(\.editMode, $editMode)
                }
            }
            .navigationTitle("Ranking")
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    if !store.rank.isEmpty {
                        Button("Sort") { confirmSort = true }
                    }
                }
                ToolbarItem(placement: .navigationBarTrailing) {
                    if !store.rank.isEmpty {
                        Button(editMode == .active ? "Done" : "Reorder") {
                            withAnimation { editMode = editMode == .active ? .inactive : .active }
                        }
                        .fontWeight(editMode == .active ? .semibold : .regular)
                    }
                }
            }
            .confirmationDialog("Re-sort your whole ranking by your ratings?", isPresented: $confirmSort, titleVisibility: .visible) {
                Button("Sort by my rating") { store.sortRankByRating() }
            }
            .navigationDestination(for: String.self) { TitleDetailView(id: $0) }
        }
    }
}
