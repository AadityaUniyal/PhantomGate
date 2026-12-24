import { ImageResponse } from "next/og";

// The link preview every page inherits (LinkedIn, X, Slack, WhatsApp…), in the site's
// Checkpoint style, in the dark theme the site opens in: hazard tape, a terminal card and a
// stamp. Static, so it is built once. Like the site, it shows an invented name only as a
// redaction bar. Colours are the dark-theme tokens in globals.css.

export const alt = "PhantomGate: an AI suggested a package that does not exist, and PhantomGate stamps it before install.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const BG = "#121110";
const CARD = "#1b1a17";
const INK = "#ece6d8"; // text and heavy rules
const SHADOW = "#000000";
const MUTED = "#aaa394";
const SIGNAL = "#f5c400";
const ON_SIGNAL = "#16140f";

const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789?.:$ ";

/** Condensed Archivo 800, cut down to plain Latin letters. Falls back to the default font. */
async function display(): Promise<ArrayBuffer | null> {
  try {
    const css = await (
      await fetch(`https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@75,800&text=${encodeURIComponent(CHARS)}`)
    ).text();
    const url = css.match(/src: url\((.+?)\) format\('(opentype|truetype)'\)/)?.[1];
    return url ? await (await fetch(url)).arrayBuffer() : null;
  } catch {
    return null;
  }
}

function Hazard() {
  return (
    <div
      style={{
        height: 22,
        width: "100%",
        display: "flex",
        backgroundImage: `repeating-linear-gradient(-45deg, ${SIGNAL} 0px, ${SIGNAL} 18px, ${ON_SIGNAL} 18px, ${ON_SIGNAL} 36px)`,
      }}
    />
  );
}

export default async function Image() {
  const font = await display();
  const head = font ? "Archivo" : "sans-serif";
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: BG, color: INK, fontFamily: head }}>
        <Hazard />
        <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "44px 64px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div style={{ width: 46, height: 46, background: SIGNAL, border: `3px solid ${ON_SIGNAL}`, display: "flex", alignItems: "center", paddingLeft: 7 }}>
              <div style={{ width: 7, height: 28, background: ON_SIGNAL }} />
              <div style={{ width: 24, height: 9, background: ON_SIGNAL }} />
            </div>
            <div style={{ fontSize: 36, fontWeight: 800, letterSpacing: 1, fontFamily: head }}>PHANTOMGATE</div>
            <div style={{ marginLeft: "auto", fontSize: 20, letterSpacing: 5, color: MUTED }}>INSPECTION POST</div>
          </div>

          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: 26, letterSpacing: 5, color: MUTED }}>YOUR AI SUGGESTED A PACKAGE.</div>
            <div style={{ display: "flex", fontSize: 112, fontWeight: 800, lineHeight: 0.95, marginTop: 14, fontFamily: head }}>
              DOES IT&nbsp;<span style={{ background: SIGNAL, color: ON_SIGNAL, padding: "0 10px" }}>EXIST?</span>
            </div>
            <div style={{ display: "flex", fontSize: 112, fontWeight: 800, lineHeight: 0.95, fontFamily: head }}>AND SHOULD IT?</div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              background: CARD,
              border: `3px solid ${INK}`,
              boxShadow: `8px 8px 0 ${SHADOW}`,
              padding: "22px 28px",
              fontSize: 30,
            }}
          >
            <span style={{ color: MUTED }}>$&nbsp;</span>phantomgate check npm:
            <div style={{ width: 230, height: 24, background: INK, marginLeft: 12 }} />
            <div
              style={{
                marginLeft: "auto",
                display: "flex",
                color: SIGNAL,
                border: `5px solid ${SIGNAL}`,
                padding: "6px 18px",
                fontSize: 30,
                fontWeight: 800,
                letterSpacing: 3,
                fontFamily: head,
                transform: "rotate(-6deg)",
              }}
            >
              PHANTOM
            </div>
          </div>
        </div>
        <Hazard />
      </div>
    ),
    { ...size, fonts: font ? [{ name: "Archivo", data: font, weight: 800, style: "normal" }] : undefined },
  );
}
