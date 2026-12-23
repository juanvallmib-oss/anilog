import SwiftUI
import UniformTypeIdentifiers

// MARK: - Search

struct SearchView: View {
    @EnvironmentObject var store: Store
    @State private var query = ""
    @State private var type: SearchType = .all
    @State private var results: [SearchItem] = []
    @State private var total = 0
    @State private var page = 0
    @State private var loading = false
    @State private var message: String?
    @State private var searchedKey = ""

    enum SearchType: String, CaseIterable, Identifiable {
        case all = "All", series = "Series", movie = "Movies"
        var id: String { rawValue }
        var param: String? {
            switch self {
            case .all: return nil
            case .series: return "series"
            case .movie: return "movie"
            }
        }
    }

    private var trimmed: String { query.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var currentKey: String { "\(trimmed)|\(type.rawValue)" }

    var body: some View {
        NavigationStack {
            Group {
                if store.apiKey.isEmpty {
                    VStack { NoKeyView(); Spacer() }
                } else {
                    VStack(spacing: 0) {
                        Picker("Type", selection: $type) {
                            ForEach(SearchType.allCases) { Text($0.rawValue).tag($0) }
                        }
                        .pickerStyle(.segmented)
                        .padding(.horizontal)
                        .padding(.bottom, 8)

                        List {
                            if let message {
                                Text(message).foregroundColor(.secondary)
                            } else if trimmed.isEmpty {
                                Text("Search by title. Results come from IMDb.").foregroundColor(.secondary)
                            }
                            ForEach(results) { r in
                                NavigationLink(value: r.imdbID) { row(r) }
                            }
                            if !results.isEmpty && page * 10 < total {
                                Button(loading ? "Loading…" : "Load more") {
                                    Task { await run(page: page + 1) }
                                }
                                .disabled(loading)
                                .frame(maxWidth: .infinity)
                            }
                        }
                        .listStyle(.plain)
                        .overlay {
                            if loading && results.isEmpty { ProgressView() }
                        }
                    }
                }
            }
            .navigationTitle("Search")
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search anime, e.g. Frieren")
            .autocorrectionDisabled()
            .task(id: currentKey) {
                try? await Task.sleep(nanoseconds: 400_000_000)
                if Task.isCancelled { return }
                await run(page: 1)
            }
            .navigationDestination(for: String.self) { TitleDetailView(id: $0) }
        }
    }

    private func row(_ r: SearchItem) -> some View {
        HStack(spacing: 12) {
            PosterView(url: r.poster)
            VStack(alignment: .leading, spacing: 3) {
                Text(r.title).font(.headline).lineLimit(2)
                Text([r.year, r.type == "movie" ? "Movie" : "Series"].filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.subheadline).foregroundColor(.secondary)
            }
            Spacer(minLength: 4)
            if let item = store.items[r.imdbID] {
                Text(item.status.label)
                    .font(.caption)
                    .foregroundColor(.secondary)
                    .padding(.horizontal, 8).padding(.vertical, 3)
                    .background(Color(.tertiarySystemFill))
                    .clipShape(Capsule())
            }
        }
    }

    @MainActor
    private func run(page p: Int) async {
        let q = trimmed
        let key = currentKey
        guard !store.apiKey.isEmpty else { return }
        // Coming back from a title re-runs .task; keep the results we already have.
        if p == 1 && key == searchedKey { return }
        if q.count < 2 {
            results = []; total = 0; page = 0; message = nil; searchedKey = ""
            return
        }
        loading = true
        if p == 1 { message = nil }
        do {
            let r = try await OMDb.search(q, page: p, type: type.param, key: store.apiKey)
            guard key == currentKey else { loading = false; return }
            var merged = p == 1 ? [] : results
            var seen = Set(merged.map(\.imdbID))
            for i in r.items where (i.type == "series" || i.type == "movie")
                && i.imdbID.hasPrefix("tt") && seen.insert(i.imdbID).inserted {
                merged.append(i)
            }
            results = merged
            total = r.total
            page = p
            searchedKey = key
            if merged.isEmpty { message = "No anime or movies matched “\(q)”." }
        } catch is CancellationError {
            loading = false
            return
        } catch let e as OMDbError {
            guard key == currentKey else { loading = false; return }
            switch e.kind {
            case .notFound:
                if p == 1 {
                    results = []; total = 0
                    message = "No results for “\(q)”. Try the English or Japanese title."
                }
                page = p
                searchedKey = key
            case .tooMany:
                results = []; total = 0; page = 0
                message = "Too many matches — type a bit more."
            default:
                message = e.message
            }
        } catch {
            message = error.localizedDescription
        }
        loading = false
    }
}

// MARK: - Settings

struct SettingsView: View {
    @EnvironmentObject var store: Store
    @State private var keyText = ""
    @State private var keyStatus: String?
    @State private var keyOK = false
    @State private var checking = false
    @State private var showImporter = false
    @State private var pendingImport: Backup?
    @State private var showImportConfirm = false
    @State private var importMessage: String?
    @State private var shareItem: ShareFile?
    @State private var confirmClear = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Text("Ratings come from IMDb through the free OMDb API. Get a free key, open the activation link they email you, then paste the key here.")
                        .font(.footnote).foregroundColor(.secondary)
                    Link("Get a free OMDb key", destination: URL(string: "https://www.omdbapi.com/apikey.aspx")!)
                    TextField("Your API key", text: $keyText)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .font(.body.monospaced())
                    Button(checking ? "Checking…" : "Save key") {
                        Task { await saveKey() }
                    }
                    .disabled(checking)
                    if let keyStatus {
                        Text(keyStatus).font(.footnote).foregroundColor(keyOK ? .green : .red)
                    }
                } header: {
                    Text("IMDb ratings")
                }

                Section {
                    Text("Your library is stored on this iPhone only. Export a backup now and then so you don’t lose it. Backups from the web version import here too.")
                        .font(.footnote).foregroundColor(.secondary)
                    Button("Export backup") { exportBackup() }
                    Button("Import backup") { showImporter = true }
                    if let importMessage {
                        Text(importMessage).font(.footnote).foregroundColor(.secondary)
                    }
                } header: {
                    Text("Backup")
                }

                Section {
                    Button("Clear cached IMDb data", role: .destructive) { confirmClear = true }
                } header: {
                    Text("Cache")
                } footer: {
                    Text("IMDb info is cached for 24 hours so titles open fast and work offline.")
                }

                Section {
                    EmptyView()
                } footer: {
                    let all = store.items.values
                    Text("\(all.count) titles · \(all.filter { $0.status == .watched }.count) watched")
                        .frame(maxWidth: .infinity)
                }
            }
            .navigationTitle("Settings")
            .onAppear { keyText = store.apiKey }
            .fileImporter(isPresented: $showImporter, allowedContentTypes: [.json]) { handleImport($0) }
            .confirmationDialog("Import backup", isPresented: $showImportConfirm, titleVisibility: .visible, presenting: pendingImport) { b in
                Button("Replace library with \(b.items.count) titles", role: .destructive) {
                    store.replace(with: b)
                    importMessage = "Imported \(b.items.count) titles."
                }
            } message: { _ in
                Text("This replaces the \(store.items.count) titles currently in your library.")
            }
            .confirmationDialog("Clear cached IMDb data?", isPresented: $confirmClear, titleVisibility: .visible) {
                Button("Clear cache", role: .destructive) { TitleCache.clear() }
            }
            .sheet(item: $shareItem) { ActivityView(items: [$0.url]) }
        }
    }

    @MainActor
    private func saveKey() async {
        let k = keyText.trimmingCharacters(in: .whitespacesAndNewlines)
        if k.isEmpty {
            store.apiKey = ""
            keyOK = true
            keyStatus = "Key removed."
            return
        }
        checking = true
        keyStatus = nil
        do {
            _ = try await OMDb.details(id: "tt0388629", key: k)
            store.apiKey = k
            keyOK = true
            keyStatus = "Key works. You’re all set."
        } catch let e as OMDbError where e.kind == .badKey {
            keyOK = false
            keyStatus = "OMDb rejected this key (“\(e.message)”). If you just signed up, open the activation link in your email first."
        } catch {
            store.apiKey = k
            keyOK = false
            keyStatus = "Saved, but couldn’t verify it: \(error.localizedDescription)"
        }
        checking = false
    }

    private func exportBackup() {
        guard let data = store.exportData() else { return }
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd"
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("anilog-backup-\(f.string(from: Date())).json")
        do {
            try data.write(to: url, options: .atomic)
            shareItem = ShareFile(url: url)
        } catch {
            importMessage = "Couldn’t create the backup file."
        }
    }

    private func handleImport(_ result: Result<URL, Error>) {
        switch result {
        case .success(let url):
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            guard let data = try? Data(contentsOf: url), let b = Store.parseBackup(data) else {
                importMessage = "That file isn’t an AniLog backup (no titles found)."
                return
            }
            importMessage = nil
            pendingImport = b
            showImportConfirm = true
        case .failure(let error):
            importMessage = error.localizedDescription
        }
    }
}
