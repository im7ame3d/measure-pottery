import localFont from "next/font/local";

// Latin fonts are bundled with the site (from @fontsource) so builds don't depend on Google Fonts.
const cormorant = localFont({
  src: [
    { path: "../app/fonts/cormorant-garamond-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "../app/fonts/cormorant-garamond-latin-500-normal.woff2", weight: "500", style: "normal" },
    { path: "../app/fonts/cormorant-garamond-latin-600-normal.woff2", weight: "600", style: "normal" },
  ],
  variable: "--font-cormorant",
  display: "swap",
  fallback: ["Georgia", "serif"],
});
const inter = localFont({
  src: [
    { path: "../app/fonts/inter-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "../app/fonts/inter-latin-500-normal.woff2", weight: "500", style: "normal" },
    { path: "../app/fonts/inter-latin-600-normal.woff2", weight: "600", style: "normal" },
  ],
  variable: "--font-inter",
  display: "swap",
  fallback: ["system-ui", "-apple-system", "Segoe UI", "Arial", "sans-serif"],
});

export const latinVars = `${cormorant.variable} ${inter.variable}`;
