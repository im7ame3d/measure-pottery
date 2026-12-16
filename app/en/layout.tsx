import type { Metadata } from "next";
import { CartProvider } from "@/components/Cart";
import { CatalogProvider } from "@/components/Catalog";
import { LangProvider } from "@/components/Lang";
import { enFontVars } from "@/lib/fonts-en";
import { getProducts } from "@/lib/catalog";
import { getContent } from "@/lib/content";
import { setContent } from "@/lib/content-store";
import { ContentProvider } from "@/components/Content";
import EditMode from "@/components/EditMode";
import { SITE_URL } from "@/lib/site";
import "../globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "Measure Ceramics — Handmade ceramics studio", template: "%s · Measure Ceramics" },
  description: "Handmade tableware for cafés and restaurants, and one-of-a-kind ceramics for your home and gifts. Made in Saudi Arabia.",
  icons: { icon: "/logo/mark.svg" },
  openGraph: { siteName: "Measure Ceramics", locale: "en_US", type: "website" },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [products, content] = await Promise.all([getProducts(), getContent()]);
  setContent(content); // for the server-rendered pages below
  return (
    <html lang="en" className={enFontVars}>
      <body>
        <ContentProvider content={content}><LangProvider lang="en"><CatalogProvider products={products}><CartProvider>{children}<EditMode /></CartProvider></CatalogProvider></LangProvider></ContentProvider>
      </body>
    </html>
  );
}
