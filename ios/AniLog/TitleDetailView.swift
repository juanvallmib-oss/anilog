import SwiftUI

struct TitleDetailView: View {
    let id: String
    @EnvironmentObject var store: Store
    @StateObject private var model: TitleModel
    @State private var confirmRemove = false

    init(id: String) {
        self.id = id
        _model = StateObject(wrappedValue: TitleModel(id: id))
    }

    private var item: LibraryItem? { store.items[id] }
    private var snapshot: TitleSnapshot? { model.details.map { TitleModel.snapshot($0, id: id) } }

    private struct Info {
        var title: String
        var meta: String
        var genre: String?
        var poster: String
        var imdb: Double?
        var votes: String?
        var plot: String?
        var isSeries: Bool
    }

    private var info: Info? {
        if let d = model.details {
            let isSeries = d.type == "series"
            let meta = [cleanValue(d.year), isSeries ? "Series" : "Movie", cleanValue(d.runtime)]
                .compactMap { $0 }.joined(separator: " · ")
            return Info(title: cleanValue(d.title) ?? id, meta: meta, genre: cleanValue(d.genre),
                        poster: (d.poster ?? "").hasPrefix("http") ? d.poster! : "",
                        imdb: parseRating(d.imdbRating), votes: cleanValue(d.imdbVotes),
                        plot: cleanValue(d.plot), isSeries: isSeries)
        }
        if let i = item {
            let isSeries = i.type == "series"
            let meta = [i.year, isSeries ? "Series" : "Movie"].filter { !$0.isEmpty }.joined(separator: " · ")
            return Info(title: i.title, meta: meta, genre: nil, poster: i.poster,
                        imdb: parseRating(i.imdbRating), votes: nil, plot: nil, isSeries: isSeries)
        }
        return nil
    }

    var body: some View {
        ScrollView {
            if let info {
                VStack(alignment: .leading, spacing: 16) {
                    header(info)
                    if let err = model.error {
                        notice(err + (model.details != nil || item != nil ? " Showing saved info." : ""))
                    }
                    controls
                    if let plot = info.plot {
                        Text(plot)
                            .font(.subheadline)
                            .lineSpacing(3)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding()
                            .background(Color(.secondarySystemBackground))
                            .clipShape(RoundedRectangle(cornerRadius: 14))
                            .padding(.horizontal)
                    }
                    if info.isSeries { episodesSection }
                    Link("View on IMDb", destination: URL(string: "https://www.imdb.com/title/\(id)/")!)
                        .font(.footnote)
                        .frame(maxWidth: .infinity)
                        .padding(.top, 8)
                }
                .padding(.vertical)
            } else if let err = model.error {
                MessageView(text: err)
            } else if store.apiKey.isEmpty {
                NoKeyView()
            } else {
                ProgressView().frame(maxWidth: .infinity).padding(.top, 80)
            }
        }
        .navigationBarTitleDisplayMode(.inline)
        .task { await model.load(apiKey: store.apiKey, store: store) }
        .confirmationDialog("Remove from your library?", isPresented: $confirmRemove, titleVisibility: .visible) {
            Button("Remove", role: .destructive) { store.remove(id) }
        } message: {
            Text("Your rating, status and episode ticks for this title will be deleted.")
        }
    }

    // MARK: header

    private func header(_ info: Info) -> some View {
        HStack(alignment: .top, spacing: 16) {
            PosterView(url: info.poster, width: 112, height: 166, radius: 10)
            VStack(alignment: .leading, spacing: 4) {
                Text(info.title).font(.title2.bold()).fixedSize(horizontal: false, vertical: true)
                Text(info.meta).font(.subheadline).foregroundColor(.secondary)
                if let g = info.genre {
                    Text(g).font(.subheadline).foregroundColor(.secondary)
                }
                HStack(spacing: 10) {
                    RatingPill(rating: info.imdb, large: true)
                    VStack(alignment: .leading, spacing: 2) {
                        SmallLabel("IMDb rating")
                        if let v = info.votes {
                            Text("\(v) votes").font(.footnote).foregroundColor(.secondary)
                        } else if info.imdb == nil {
                            Text("Not rated yet").font(.footnote).foregroundColor(.secondary)
                        }
                    }
                }
                .padding(.top, 8)
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal)
    }

    private func notice(_ text: String) -> some View {
        Text(text)
            .font(.footnote)
            .foregroundColor(.red)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(12)
            .background(Color(.secondarySystemBackground))
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .padding(.horizontal)
    }

    // MARK: status + rating

    private var controls: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 4) {
                ForEach(WatchStatus.allCases) { s in
                    let on = item?.status == s
                    Button {
                        store.setStatus(id, s, snapshot: snapshot)
                    } label: {
                        Text(s.label)
                            .font(.subheadline.weight(.medium))
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                            .foregroundColor(on ? .primary : .secondary)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 8)
                            .background(on ? Color(.systemBackground) : Color.clear)
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                            .shadow(color: on ? .black.opacity(0.12) : .clear, radius: 2, y: 1)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(3)
            .background(Color(.tertiarySystemFill))
            .clipShape(RoundedRectangle(cornerRadius: 11))

            HStack {
                SmallLabel("Your rating")
                Spacer()
                Text(item?.myRating.map { "\($0) / 10" } ?? "Not rated")
                    .font(.subheadline.weight(.semibold))
            }

            HStack(spacing: 4) {
                ForEach(1...10, id: \.self) { n in
                    let mine = item?.myRating ?? 0
                    let on = n <= mine
                    Button {
                        store.setRating(id, n, snapshot: snapshot)
                    } label: {
                        Text("\(n)")
                            .font(.subheadline.weight(.semibold))
                            .monospacedDigit()
                            .foregroundColor(on ? Color(hex: 0x1A1A1A) : .secondary)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 9)
                            .background(on ? Color.star : Color(.tertiarySystemFill))
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                            .overlay(
                                RoundedRectangle(cornerRadius: 8)
                                    .strokeBorder(Color.primary, lineWidth: n == mine ? 2 : 0)
                            )
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Rate \(n)")
                }
            }

            if let item {
                HStack {
                    if item.status == .watched, let idx = store.rank.firstIndex(of: id) {
                        Text("Ranked #\(idx + 1) of \(store.rank.count)")
                    } else {
                        Text("In your library")
                    }
                    Spacer()
                    Button("Remove", role: .destructive) { confirmRemove = true }
                        .foregroundColor(.red)
                }
                .font(.subheadline)
                .foregroundColor(.secondary)
            } else {
                Text("Pick a status or rating to add it to your library.")
                    .font(.subheadline)
                    .foregroundColor(.secondary)
            }
        }
        .padding()
        .background(Color(.secondarySystemBackground))
        .clipShape(RoundedRectangle(cornerRadius: 14))
        .padding(.horizontal)
    }

    // MARK: episodes

    @ViewBuilder
    private var episodesSection: some View {
        let seasons = model.availableSeasons
        VStack(alignment: .leading, spacing: 10) {
            Text("Episode ratings").font(.title3.bold()).padding(.horizontal).padding(.top, 8)

            if !model.seasonErrors.isEmpty {
                notice("Some seasons didn’t load: " + model.seasonErrors.prefix(3).joined(separator: " · "))
            }

            if seasons.isEmpty {
                if model.seasonErrors.isEmpty {
                    Text(emptyEpisodesText)
                        .font(.subheadline)
                        .foregroundColor(.secondary)
                        .padding(.horizontal)
                }
            } else {
                let sel = seasons.contains(model.selectedSeason ?? -1) ? model.selectedSeason! : seasons[0]
                let eps = model.seasons[sel] ?? []
                let allEps = seasons.flatMap { model.seasons[$0] ?? [] }
                let keys = eps.map { "\(sel)x\($0.number)" }
                let seenCount = keys.filter { item?.eps[$0] == true }.count

                Text("\(seasons.count) season\(seasons.count == 1 ? "" : "s") · \(allEps.count) episodes · average \(formatRating(average(allEps)))\(model.loadingSeasons ? " · loading more…" : "")")
                    .font(.footnote)
                    .foregroundColor(.secondary)
                    .padding(.horizontal)

                HeatmapView(seasons: seasons, data: model.seasons, selected: sel) { model.selectedSeason = $0 }

                if seasons.count > 1 {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            ForEach(seasons, id: \.self) { s in
                                Button("Season \(s)") { model.selectedSeason = s }
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundColor(s == sel ? Color(.systemBackground) : .secondary)
                                    .padding(.horizontal, 13).padding(.vertical, 6)
                                    .background(s == sel ? Color.primary : Color(.tertiarySystemFill))
                                    .clipShape(Capsule())
                                    .buttonStyle(.plain)
                            }
                        }
                        .padding(.horizontal)
                    }
                }

                HStack {
                    Text("Season \(sel)").font(.headline)
                    + Text(" · avg \(formatRating(average(eps)))" + (item != nil ? " · \(seenCount)/\(eps.count) seen" : ""))
                        .font(.subheadline).foregroundColor(.secondary)
                    Spacer()
                    Button(seenCount == eps.count && !eps.isEmpty ? "Unmark all" : "Mark all seen") {
                        store.setEpisodes(id, keys: keys, seen: seenCount != eps.count, snapshot: snapshot)
                    }
                    .font(.subheadline)
                }
                .padding(.horizontal)

                LazyVStack(spacing: 0) {
                    ForEach(eps) { ep in
                        episodeRow(ep, key: "\(sel)x\(ep.number)")
                        Divider().padding(.leading, 52)
                    }
                }
            }
        }
    }

    private var emptyEpisodesText: String {
        if model.loadingSeasons { return "Loading episode ratings…" }
        if model.details == nil {
            return store.apiKey.isEmpty ? "Add your OMDb key in Settings to load episode ratings." : "Loading…"
        }
        return "No episode data on IMDb for this title."
    }

    private func average(_ eps: [Episode]) -> Double? {
        let r = eps.compactMap(\.rating)
        return r.isEmpty ? nil : r.reduce(0, +) / Double(r.count)
    }

    private func episodeRow(_ ep: Episode, key: String) -> some View {
        let seen = item?.eps[key] == true
        return HStack(spacing: 10) {
            Button {
                store.toggleEpisode(id, key: key, snapshot: snapshot)
            } label: {
                ZStack {
                    Circle()
                        .fill(seen ? Color.primary : Color.clear)
                    Circle()
                        .strokeBorder(seen ? Color.primary : Color(.separator), lineWidth: 1.5)
                    if seen {
                        Image(systemName: "checkmark")
                            .font(.system(size: 12, weight: .bold))
                            .foregroundColor(Color(.systemBackground))
                    }
                }
                .frame(width: 26, height: 26)
                .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(seen ? "Mark episode \(ep.number) unseen" : "Mark episode \(ep.number) seen")

            VStack(alignment: .leading, spacing: 2) {
                (Text("E\(ep.number)  ").foregroundColor(.secondary).fontWeight(.semibold)
                 + Text(ep.title).foregroundColor(seen ? .secondary : .primary))
                    .font(.subheadline)
                    .lineLimit(1)
                if let d = formatReleaseDate(ep.released) {
                    Text(d).font(.caption).foregroundColor(.secondary)
                }
            }
            Spacer(minLength: 8)
            RatingPill(rating: ep.rating)
        }
        .padding(.horizontal)
        .padding(.vertical, 8)
    }
}

struct HeatmapView: View {
    let seasons: [Int]
    let data: [Int: [Episode]]
    let selected: Int
    let onSelect: (Int) -> Void

    var body: some View {
        let maxLen = seasons.map { data[$0]?.count ?? 0 }.max() ?? 0
        ScrollView(.horizontal, showsIndicators: false) {
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 2) {
                    Color.clear.frame(width: 30, height: 14)
                    ForEach(0..<maxLen, id: \.self) { i in
                        Text("\(i + 1)")
                            .font(.system(size: 10, weight: .semibold))
                            .foregroundColor(.secondary)
                            .frame(width: 32)
                    }
                }
                ForEach(seasons, id: \.self) { s in
                    let eps = data[s] ?? []
                    HStack(spacing: 2) {
                        Text("S\(s)")
                            .font(.system(size: 11, weight: .bold))
                            .foregroundColor(s == selected ? .primary : .secondary)
                            .frame(width: 30, alignment: .leading)
                        ForEach(0..<maxLen, id: \.self) { i in
                            if i < eps.count {
                                Text(eps[i].rating.map { String(format: "%.1f", $0) } ?? "")
                                    .font(.system(size: 11, weight: .bold))
                                    .monospacedDigit()
                                    .foregroundColor(RatingColor.foreground(eps[i].rating))
                                    .frame(width: 32, height: 24)
                                    .background(RatingColor.background(eps[i].rating))
                                    .clipShape(RoundedRectangle(cornerRadius: 4))
                            } else {
                                Color.clear.frame(width: 32, height: 24)
                            }
                        }
                    }
                    .contentShape(Rectangle())
                    .onTapGesture { onSelect(s) }
                }
            }
            .padding(.horizontal)
        }
    }
}
