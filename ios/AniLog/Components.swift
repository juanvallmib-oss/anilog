import SwiftUI
import UIKit

extension Color {
    init(hex: UInt32) {
        self.init(red: Double((hex >> 16) & 0xff) / 255,
                  green: Double((hex >> 8) & 0xff) / 255,
                  blue: Double(hex & 0xff) / 255)
    }
    static let star = Color(hex: 0xE0A526)
}

enum RatingColor {
    static func background(_ r: Double?) -> Color {
        guard let r else { return Color(.tertiarySystemFill) }
        if r >= 9 { return Color(hex: 0x1D6B44) }
        if r >= 8 { return Color(hex: 0x3D9160) }
        if r >= 7 { return Color(hex: 0xC6D26A) }
        if r >= 6 { return Color(hex: 0xF0C75E) }
        if r >= 5 { return Color(hex: 0xE8955A) }
        return Color(hex: 0xC9503F)
    }

    static func foreground(_ r: Double?) -> Color {
        guard let r else { return .secondary }
        if r >= 8 || r < 5 { return .white }
        return Color(hex: 0x1A1A1A)
    }
}

func formatRating(_ r: Double?) -> String {
    guard let r else { return "–" }
    return String(format: "%.1f", r)
}

struct RatingPill: View {
    let rating: Double?
    var large = false

    var body: some View {
        Text(formatRating(rating))
            .font(large ? .title3.weight(.bold) : .footnote.weight(.bold))
            .monospacedDigit()
            .foregroundColor(RatingColor.foreground(rating))
            .padding(.horizontal, large ? 10 : 6)
            .padding(.vertical, large ? 6 : 2)
            .frame(minWidth: large ? 56 : 34)
            .background(RatingColor.background(rating))
            .clipShape(RoundedRectangle(cornerRadius: large ? 9 : 6))
    }
}

struct PosterView: View {
    let url: String
    var width: CGFloat = 46
    var height: CGFloat = 68
    var radius: CGFloat = 6

    var body: some View {
        AsyncImage(url: URL(string: url)) { phase in
            if let image = phase.image {
                image.resizable().scaledToFill()
            } else {
                Color(.tertiarySystemFill)
            }
        }
        .frame(width: width, height: height)
        .clipShape(RoundedRectangle(cornerRadius: radius))
    }
}

struct SmallLabel: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View {
        Text(text.uppercased())
            .font(.caption2.weight(.semibold))
            .foregroundColor(.secondary)
    }
}

struct ScoresLine: View {
    let imdb: Double?
    let mine: Int?

    var body: some View {
        HStack(spacing: 6) {
            SmallLabel("IMDb")
            RatingPill(rating: imdb)
            SmallLabel("You").padding(.leading, 6)
            Text(mine.map(String.init) ?? "–")
                .font(.subheadline.weight(.semibold))
                .monospacedDigit()
        }
    }
}

struct ItemRow: View {
    let item: LibraryItem

    var body: some View {
        HStack(spacing: 12) {
            PosterView(url: item.poster)
            VStack(alignment: .leading, spacing: 3) {
                Text(item.title).font(.headline).lineLimit(1)
                Text([item.year, item.status.label].filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.subheadline).foregroundColor(.secondary).lineLimit(1)
                ScoresLine(imdb: parseRating(item.imdbRating), mine: item.myRating)
                    .padding(.top, 2)
            }
        }
        .padding(.vertical, 2)
    }
}

struct MessageView: View {
    let text: String
    var body: some View {
        Text(text)
            .font(.subheadline)
            .foregroundColor(.secondary)
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 40)
            .padding(.horizontal, 24)
    }
}

struct NoKeyView: View {
    var body: some View {
        MessageView(text: "To search and see IMDb ratings, add your free OMDb API key in the Settings tab.")
    }
}

func formatReleaseDate(_ s: String) -> String? {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.dateFormat = "yyyy-MM-dd"
    guard let d = f.date(from: s) else { return nil }
    return d.formatted(date: .abbreviated, time: .omitted)
}

struct ShareFile: Identifiable {
    let id = UUID()
    let url: URL
}

struct ActivityView: UIViewControllerRepresentable {
    let items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: items, applicationActivities: nil)
    }
    func updateUIViewController(_ vc: UIActivityViewController, context: Context) {}
}
