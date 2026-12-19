import { ImageResponse } from "next/og";

// The link preview every page inherits (LinkedIn, X, Slack, WhatsApp…). Static, so it is built
// once. Like the site, it shows an invented name only as a redaction bar.

export const alt = "PhantomGate: an AI suggested a package that does not exist, and PhantomGate flags it before install.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const BG = "#08090b";
const SURFACE = "#0e1013";
const BORDER = "#2b3038";
const TEXT = "#e8eaed";
const MUTED = "#9ba1a9";
const ACCENT = "#8b85ff";

function Bar({ w }: { w: number }) {
  return <div style={{ width: w, height: 22, borderRadius: 4, background: "#c9ccd1", marginLeft: 12 }} />;
}

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: BG,
          backgroundImage: `radial-gradient(${BORDER} 1px, transparent 1px)`,
          backgroundSize: "28px 28px",
          padding: "64px 72px",
          color: TEXT,
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 10,
              border: `3px solid ${ACCENT}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <div style={{ width: 16, height: 16, borderRadius: 8, border: `3px dashed ${ACCENT}` }} />
          </div>
          <div style={{ fontSize: 30, fontWeight: 600 }}>PhantomGate</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 30, color: ACCENT, fontStyle: "italic" }}>Your AI suggested a package.</div>
          <div style={{ fontSize: 76, fontWeight: 700, lineHeight: 1.1, marginTop: 10, letterSpacing: -1.5 }}>
            Does it exist — and should it?
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            background: SURFACE,
            border: `1px solid ${BORDER}`,
            borderRadius: 14,
            padding: "26px 30px",
            fontFamily: "monospace",
            fontSize: 26,
            gap: 14,
          }}
        >
          <div style={{ display: "flex", alignItems: "center" }}>
            <span style={{ color: MUTED }}>$&nbsp;</span>phantomgate check npm:
            <Bar w={220} />
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
            <span
              style={{
                color: ACCENT,
                border: `2px solid ${ACCENT}`,
                borderRadius: 999,
                padding: "2px 14px",
                fontSize: 20,
                letterSpacing: 2,
              }}
            >
              PHANTOM
            </span>
            <span style={{ color: MUTED }}>does not exist · anyone could register it · exit 1</span>
          </div>
        </div>
      </div>
    ),
    size,
  );
}
