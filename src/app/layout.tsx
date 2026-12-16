import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans_Arabic, Noto_Naskh_Arabic } from "next/font/google";
import "./globals.css";

const ui = IBM_Plex_Sans_Arabic({
  variable: "--font-ui",
  subsets: ["arabic", "latin"],
  weight: ["300", "400", "500", "600", "700"],
  display: "swap",
});

const naskh = Noto_Naskh_Arabic({
  variable: "--font-doc",
  subsets: ["arabic"],
  weight: ["400", "500", "600"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "مدقق النصوص والامتحانات والأدلة العربية",
  description:
    "تدقيق شامل لأوراق العمل والامتحانات والأدلة العربية: لغوي ونحوي وإملائي، علامات الترقيم، التنسيق، ومواضع الصور، مع رقم الصفحة والسطر لكل ملاحظة.",
};

export const viewport: Viewport = {
  themeColor: "#f6f4ee",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ar" dir="rtl" className={`${ui.variable} ${naskh.variable} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
