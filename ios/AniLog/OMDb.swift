import Foundation

struct OMDbError: LocalizedError {
    enum Kind { case network, notFound, badKey, limit, tooMany, other }
    let kind: Kind
    let message: String
    var errorDescription: String? { message }

    static func from(_ message: String) -> OMDbError {
        let m = message.lowercased()
        if m.contains("not found") { return OMDbError(kind: .notFound, message: message) }
        if m.contains("api key") { return OMDbError(kind: .badKey, message: message) }
        if m.contains("too many results") { return OMDbError(kind: .tooMany, message: message) }
        if m.contains("limit") { return OMDbError(kind: .limit, message: message) }
        return OMDbError(kind: .other, message: message)
    }
}

struct SearchItem: Decodable, Identifiable, Hashable {
    let title: String
    let year: String
    let imdbID: String
    let type: String
    let poster: String
    var id: String { imdbID }

    enum CodingKeys: String, CodingKey {
        case title = "Title", year = "Year", imdbID, type = "Type", poster = "Poster"
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        title = (try? c.decode(String.self, forKey: .title)) ?? ""
        year = (try? c.decode(String.self, forKey: .year)) ?? ""
        imdbID = (try? c.decode(String.self, forKey: .imdbID)) ?? ""
        type = (try? c.decode(String.self, forKey: .type)) ?? ""
        let p = (try? c.decode(String.self, forKey: .poster)) ?? ""
        poster = p.hasPrefix("http") ? p : ""
    }
}

struct TitleDetails: Codable {
    var title: String?
    var year: String?
    var runtime: String?
    var genre: String?
    var plot: String?
    var poster: String?
    var imdbRating: String?
    var imdbVotes: String?
    var imdbID: String?
    var type: String?
    var totalSeasons: String?

    enum CodingKeys: String, CodingKey {
        case title = "Title", year = "Year", runtime = "Runtime", genre = "Genre", plot = "Plot",
             poster = "Poster", imdbRating, imdbVotes, imdbID, type = "Type", totalSeasons
    }
}

struct Episode: Codable, Identifiable, Hashable {
    let number: Int
    let title: String
    let rating: Double?
    let released: String
    var id: Int { number }
}

func parseRating(_ s: String?) -> Double? {
    guard let s, let v = Double(s), v > 0 else { return nil }
    return v
}

func cleanValue(_ s: String?) -> String? {
    guard let s, !s.isEmpty, s != "N/A" else { return nil }
    return s
}

private struct Envelope: Decodable {
    let response: String?
    let error: String?
    enum CodingKeys: String, CodingKey { case response = "Response", error = "Error" }
}

private struct SearchResponse: Decodable {
    let search: [SearchItem]?
    let totalResults: String?
    enum CodingKeys: String, CodingKey { case search = "Search", totalResults }
}

private struct SeasonResponse: Decodable {
    struct Raw: Decodable {
        let title: String?
        let released: String?
        let episode: String?
        let imdbRating: String?
        enum CodingKeys: String, CodingKey {
            case title = "Title", released = "Released", episode = "Episode", imdbRating
        }
    }
    let episodes: [Raw]?
    enum CodingKeys: String, CodingKey { case episodes = "Episodes" }
}

enum OMDb {
    private static func request<T: Decodable>(_ params: [(String, String)], key: String, as type: T.Type) async throws -> T {
        let k = key.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !k.isEmpty else {
            throw OMDbError(kind: .badKey, message: "Add your OMDb API key in Settings first.")
        }
        var comps = URLComponents(string: "https://www.omdbapi.com/")!
        comps.queryItems = [URLQueryItem(name: "apikey", value: k)] + params.map { URLQueryItem(name: $0.0, value: $0.1) }
        guard let url = comps.url else { throw OMDbError(kind: .other, message: "Bad request.") }

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(from: url)
        } catch {
            if (error as? URLError)?.code == .cancelled || error is CancellationError { throw CancellationError() }
            throw OMDbError(kind: .network, message: "Network error — check your connection.")
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        // OMDb sends errors as JSON with non-200 codes (e.g. 401), so always read the body.
        guard let env = try? JSONDecoder().decode(Envelope.self, from: data) else {
            throw OMDbError(kind: .other, message: "Unexpected response from OMDb (HTTP \(status)).")
        }
        if env.response == "False" {
            throw OMDbError.from(env.error ?? "Unknown OMDb error.")
        }
        do {
            return try JSONDecoder().decode(T.self, from: data)
        } catch {
            throw OMDbError(kind: .other, message: "Couldn’t read OMDb’s response.")
        }
    }

    static func search(_ q: String, page: Int, type: String?, key: String) async throws -> (items: [SearchItem], total: Int) {
        var params = [("s", q), ("page", String(page))]
        if let type { params.append(("type", type)) }
        let r = try await request(params, key: key, as: SearchResponse.self)
        return (r.search ?? [], Int(r.totalResults ?? "") ?? 0)
    }

    static func details(id: String, key: String) async throws -> TitleDetails {
        try await request([("i", id), ("plot", "full")], key: key, as: TitleDetails.self)
    }

    static func season(id: String, n: Int, key: String) async throws -> [Episode] {
        let r = try await request([("i", id), ("Season", String(n))], key: key, as: SeasonResponse.self)
        var seen = Set<Int>()
        var out: [Episode] = []
        for raw in r.episodes ?? [] {
            guard let e = Int(raw.episode ?? ""), seen.insert(e).inserted else { continue }
            out.append(Episode(number: e,
                               title: cleanValue(raw.title) ?? "Episode \(e)",
                               rating: parseRating(raw.imdbRating),
                               released: raw.released ?? ""))
        }
        return out.sorted { $0.number < $1.number }
    }
}

// MARK: - Disk cache (24 h), so titles open instantly and work offline.

struct CachedTitle: Codable {
    var fetchedAt: Date
    var details: TitleDetails
    var seasons: [String: [Episode]]
}

enum TitleCache {
    static let ttl: TimeInterval = 24 * 60 * 60

    private static var dir: URL {
        let d = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("omdb", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }

    static func read(_ id: String) -> CachedTitle? {
        guard let data = try? Data(contentsOf: dir.appendingPathComponent("\(id).json")) else { return nil }
        return try? JSONDecoder().decode(CachedTitle.self, from: data)
    }

    static func write(_ c: CachedTitle, id: String) {
        guard let data = try? JSONEncoder().encode(c) else { return }
        try? data.write(to: dir.appendingPathComponent("\(id).json"), options: .atomic)
    }

    static func clear() {
        try? FileManager.default.removeItem(at: dir)
    }
}

// MARK: - Loads one title's details and every season's episode ratings.

@MainActor
final class TitleModel: ObservableObject {
    let id: String
    @Published var details: TitleDetails?
    @Published var seasons: [Int: [Episode]] = [:]
    @Published var loadingSeasons = false
    @Published var seasonErrors: [String] = []
    @Published var error: String?
    @Published var selectedSeason: Int?

    private var cache: CachedTitle?
    private var loaded = false

    init(id: String) {
        self.id = id
        if let c = TitleCache.read(id) {
            cache = c
            details = c.details
            seasons = TitleModel.intKeys(c.seasons)
        }
    }

    static func intKeys(_ s: [String: [Episode]]) -> [Int: [Episode]] {
        var out: [Int: [Episode]] = [:]
        for (k, v) in s { if let n = Int(k) { out[n] = v } }
        return out
    }

    static func snapshot(_ d: TitleDetails, id: String) -> TitleSnapshot {
        TitleSnapshot(title: cleanValue(d.title) ?? id,
                      year: cleanValue(d.year) ?? "",
                      poster: (d.poster ?? "").hasPrefix("http") ? d.poster! : "",
                      type: d.type == "movie" ? "movie" : "series",
                      imdbRating: d.imdbRating ?? "N/A")
    }

    var isSeries: Bool { details?.type == "series" }

    var seasonCount: Int {
        guard let d = details, d.type == "series" else { return 0 }
        if let n = Int(d.totalSeasons ?? ""), n > 0 { return min(n, 80) }
        return 1
    }

    var availableSeasons: [Int] {
        guard seasonCount > 0 else { return [] }
        return (1...seasonCount).filter { !(seasons[$0]?.isEmpty ?? true) }
    }

    func load(apiKey: String, store: Store) async {
        guard !loaded, !apiKey.isEmpty else { return }
        loaded = true
        var entry = cache

        let stale = entry.map { Date().timeIntervalSince($0.fetchedAt) > TitleCache.ttl } ?? true
        if stale {
            do {
                let d = try await OMDb.details(id: id, key: apiKey)
                let fresh = CachedTitle(fetchedAt: Date(), details: d, seasons: [:])
                entry = fresh
                cache = fresh
                details = d
                seasons = [:]
                error = nil
                TitleCache.write(fresh, id: id)
            } catch is CancellationError {
                loaded = false
                return
            } catch {
                // Offline or other failure: keep showing saved data if there is any.
                if let e = error as? OMDbError, e.kind == .network, entry != nil {
                    // stale data is fine
                } else {
                    self.error = error.localizedDescription
                }
                if entry == nil { return }
            }
        }

        guard var e = entry else { return }
        store.refreshSnapshot(id, TitleModel.snapshot(e.details, id: id))
        guard e.details.type == "series" else { return }

        let need = (1...max(seasonCount, 1)).filter { e.seasons[String($0)] == nil }
        guard !need.isEmpty else { return }
        loadingSeasons = true
        var errs: [String] = []
        let tid = id
        var start = 0
        while start < need.count {
            let chunk = Array(need[start..<min(start + 4, need.count)])
            start += 4
            let results = await withTaskGroup(of: (Int, Result<[Episode], Error>).self) { group -> [(Int, Result<[Episode], Error>)] in
                for n in chunk {
                    group.addTask {
                        do { return (n, .success(try await OMDb.season(id: tid, n: n, key: apiKey))) }
                        catch { return (n, .failure(error)) }
                    }
                }
                var out: [(Int, Result<[Episode], Error>)] = []
                for await r in group { out.append(r) }
                return out
            }
            for (n, r) in results {
                switch r {
                case .success(let eps):
                    e.seasons[String(n)] = eps
                case .failure(let err):
                    if let oe = err as? OMDbError, oe.kind == .notFound {
                        e.seasons[String(n)] = []
                    } else if !(err is CancellationError) {
                        errs.append("Season \(n): \(err.localizedDescription)")
                    }
                }
            }
        }
        cache = e
        TitleCache.write(e, id: id)
        seasons = TitleModel.intKeys(e.seasons)
        seasonErrors = errs.sorted()
        loadingSeasons = false
        if Task.isCancelled { loaded = false }
    }
}
