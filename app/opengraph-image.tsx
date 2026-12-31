import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";

// Share image for every page without its own (see app/plaatje for cases).
// No request data, so Next makes it once at build time.
export const alt = "DetectiveNights";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  const [anton, figtree] = await Promise.all([
    readFile(path.join(process.cwd(), "assets/anton.woff")),
    readFile(path.join(process.cwd(), "assets/figtree-bold.woff")),
  ]);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", background: "#111111", padding: 72, color: "#f3e9d2" }}>
        <div style={{ display: "flex", fontFamily: "Anton", fontSize: 168, lineHeight: 1 }}>
          DETECTIVE<span style={{ color: "#f6c326" }}>NIGHTS</span>
        </div>
        {/* English on purpose: this image can't know who will see it. */}
        <div style={{ display: "flex", marginTop: 34, fontFamily: "Figtree", fontSize: 44, lineHeight: 1.35 }}>
          A strange story. Yes-or-no questions only. What really happened?
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Anton", data: anton, weight: 400 },
        { name: "Figtree", data: figtree, weight: 700 },
      ],
    }
  );
}
