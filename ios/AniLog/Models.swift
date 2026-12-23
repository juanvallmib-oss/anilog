import Foundation
import SwiftUI

enum WatchStatus: String, Codable, CaseIterable, Identifiable {
    case plan, watching, watched

    var id: String { rawValue }

    var label: String {
        switch self {
        case .plan: return "Plan to watch"
        case .watching: return "Watching"
        case .watched: return "Watched"
        }
    }
}

/// One title in the library. Field names match the web app's backup format,
/// so backups move between the two versions.
struct LibraryItem: Codable, Identifiable, Equatable {
    var id: String
    var title: String
    var year: String
    var poster: String
    var type: String            // "series" or "movie"
    var imdbRating: String      // as OMDb returns it, e.g. "8.7" or "N/A"
    var status: WatchStatus
    var myRating: Int?          // 1...10
    var addedAt: Double         // milliseconds since 1970
    var eps: [String: Bool]     // "1x3" = season 1 episode 3 seen
}

extension LibraryItem {
    // Lenient decoding so a slightly off backup file still imports.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = (try? c.decode(String.self, forKey: .id)) ?? ""
        title = (try? c.decode(String.self, forKey: .title)) ?? ""
        year = (try? c.decode(String.self, forKey: .year)) ?? ""
        let p = (try? c.decode(String.self, forKey: .poster)) ?? ""
        poster = p.hasPrefix("http") ? p : ""
        type = (try? c.decode(String.self, forKey: .type)) == "movie" ? "movie" : "series"
        imdbRating = (try? c.decode(String.self, forKey: .imdbRating)) ?? "N/A"
        status = (try? c.decode(WatchStatus.self, forKey: .status)) ?? .plan
        if let r = try? c.decode(Int.self, forKey: .myRating), (1...10).contains(r) {
            myRating = r
        } else {
            myRating = nil
        }
        let added = (try? c.decode(Double.self, forKey: .addedAt)) ?? 0
        addedAt = added > 0 ? added : Date().timeIntervalSince1970 * 1000
        let rawEps = (try? c.decode([String: Bool].self, forKey: .eps)) ?? [:]
        eps = rawEps.filter { $0.value && $0.key.range(of: #"^\d+x\d+$"#, options: .regularExpression) != nil }
    }
}

struct Backup: Codable {
    var app: String?
    var version: Int?
    var items: [String: LibraryItem]
    var rank: [String]?
}

struct TitleSnapshot {
    var title: String
    var year: String
    var poster: String
    var type: String
    var imdbRating: String
}

@MainActor
final class Store: ObservableObject {
    @Published private(set) var items: [String: LibraryItem] = [:]
    @Published private(set) var rank: [String] = []
    @Published var apiKey: String {
        didSet { UserDefaults.standard.set(apiKey, forKey: "omdbKey") }
    }

    private let fileURL: URL

    init() {
        apiKey = UserDefaults.standard.string(forKey: "omdbKey") ?? ""
        let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        fileURL = dir.appendingPathComponent("library.json")
        if let data = try? Data(contentsOf: fileURL), let b = Store.parseBackup(data, allowEmpty: true) {
            apply(b)
        }
    }

    // MARK: persistence

    static func parseBackup(_ data: Data, allowEmpty: Bool = false) -> Backup? {
        guard var b = try? JSONDecoder().decode(Backup.self, from: data) else { return nil }
        var clean: [String: LibraryItem] = [:]
        for (key, value) in b.items where key.range(of: #"^tt\d+$"#, options: .regularExpression) != nil {
            var it = value
            it.id = key
            if it.title.isEmpty { it.title = key }
            clean[key] = it
        }
        if clean.isEmpty && !allowEmpty { return nil }
        b.items = clean
        return b
    }

    private func apply(_ b: Backup) {
        items = b.items
        var seen = Set<String>()
        rank = (b.rank ?? []).filter { items[$0] != nil && seen.insert($0).inserted }
        syncRank()
    }

    func replace(with b: Backup) {
        apply(b)
        save()
    }

    func save() {
        let b = Backup(app: "anilog", version: 1, items: items, rank: rank)
        do {
            let data = try JSONEncoder().encode(b)
            try data.write(to: fileURL, options: .atomic)
        } catch {
            print("AniLog: save failed: \(error)")
        }
    }

    func exportData() -> Data? {
        let enc = JSONEncoder()
        enc.outputFormatting = [.prettyPrinted, .sortedKeys]
        return try? enc.encode(Backup(app: "anilog", version: 1, items: items, rank: rank))
    }

    // MARK: ranking

    /// Rank holds exactly the watched titles: drop the rest, append any missing.
    private func syncRank() {
        let watched = items.values.filter { $0.status == .watched }
        let ids = Set(watched.map(\.id))
        var seen = Set<String>()
        var r = rank.filter { ids.contains($0) && seen.insert($0).inserted }
        for it in watched.sorted(by: { $0.addedAt < $1.addedAt }) where !seen.contains(it.id) {
            r.append(it.id)
            seen.insert(it.id)
        }
        rank = r
    }

    /// Put a newly watched title after everything rated the same or higher.
    private func placeInRank(_ id: String) {
        rank.removeAll { $0 == id }
        var idx = rank.count
        if let r = items[id]?.myRating,
           let i = rank.firstIndex(where: { (items[$0]?.myRating ?? 0) < r }) {
            idx = i
        }
        rank.insert(id, at: idx)
    }

    func moveRank(from: IndexSet, to: Int) {
        rank.move(fromOffsets: from, toOffset: to)
        save()
    }

    func sortRankByRating() {
        rank = rank.enumerated().sorted { a, b in
            let x = items[a.element]?.myRating, y = items[b.element]?.myRating
            switch (x, y) {
            case let (x?, y?) where x != y: return x > y
            case (nil, _?): return false
            case (_?, nil): return true
            default: return a.offset < b.offset
            }
        }.map(\.element)
        save()
    }

    // MARK: editing

    /// true = just created, false = already there, nil = can't create (no info yet).
    private func ensure(_ id: String, status: WatchStatus, snapshot: TitleSnapshot?) -> Bool? {
        if items[id] != nil { return false }
        guard let s = snapshot else { return nil }
        items[id] = LibraryItem(id: id, title: s.title, year: s.year, poster: s.poster, type: s.type,
                                imdbRating: s.imdbRating, status: status, myRating: nil,
                                addedAt: Date().timeIntervalSince1970 * 1000, eps: [:])
        return true
    }

    func setStatus(_ id: String, _ status: WatchStatus, snapshot: TitleSnapshot?) {
        guard let created = ensure(id, status: status, snapshot: snapshot) else { return }
        let was = created ? nil : items[id]?.status
        items[id]?.status = status
        if status == .watched && was != .watched { placeInRank(id) }
        syncRank()
        save()
    }

    /// Rating a title not in the library adds it as Watched. Tapping the current rating clears it.
    func setRating(_ id: String, _ n: Int, snapshot: TitleSnapshot?) {
        guard let created = ensure(id, status: .watched, snapshot: snapshot) else { return }
        if !created && items[id]?.myRating == n {
            items[id]?.myRating = nil
        } else {
            items[id]?.myRating = n
        }
        if created { placeInRank(id) }
        syncRank()
        save()
    }

    /// Ticking an episode of a title not in the library adds it as Watching.
    func toggleEpisode(_ id: String, key: String, snapshot: TitleSnapshot?) {
        guard ensure(id, status: .watching, snapshot: snapshot) != nil else { return }
        if items[id]?.eps[key] == true {
            items[id]?.eps[key] = nil
        } else {
            items[id]?.eps[key] = true
        }
        save()
    }

    func setEpisodes(_ id: String, keys: [String], seen: Bool, snapshot: TitleSnapshot?) {
        guard ensure(id, status: .watching, snapshot: snapshot) != nil else { return }
        for k in keys { items[id]?.eps[k] = seen ? true : nil }
        save()
    }

    func remove(_ id: String) {
        items[id] = nil
        syncRank()
        save()
    }

    /// Keep the saved title info (poster, IMDb rating) up to date.
    func refreshSnapshot(_ id: String, _ s: TitleSnapshot) {
        guard var it = items[id] else { return }
        it.title = s.title
        it.year = s.year
        it.poster = s.poster
        it.type = s.type
        it.imdbRating = s.imdbRating
        if it != items[id] {
            items[id] = it
            save()
        }
    }
}
