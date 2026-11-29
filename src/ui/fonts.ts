// Bundle the Arabic face with the app so text renders the same offline, in the
// native shells, and on devices without a good Naskh font.
import naskh400 from "@fontsource/noto-naskh-arabic/files/noto-naskh-arabic-arabic-400-normal.woff2?url";
import naskh700 from "@fontsource/noto-naskh-arabic/files/noto-naskh-arabic-arabic-700-normal.woff2?url";

export function loadFonts() {
  if (typeof FontFace === "undefined") return;
  for (const [src, weight] of [
    [naskh400, "400"],
    [naskh700, "700"],
  ] as const) {
    const face = new FontFace("Liturgy Naskh", `url(${src}) format("woff2")`, { weight, display: "swap" });
    face.load().then((f) => document.fonts.add(f)).catch(() => undefined);
  }
}
