import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import Announcer from "./a11y/Announcer";

// Inter, stored in the repo (app/fonts, SIL Open Font License) rather than fetched from Google Fonts at build time:
// when the build can't reach Google, the deploy fails. One variable file covers weights 400–700 (Latin characters).
const inter = localFont({ src: "./fonts/inter-latin.woff2", weight: "400 700", display: "swap", variable: "--font-inter" });

export const metadata: Metadata = {
  title: "Stride One — Interactive Exhibit",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={inter.variable}>
      <body>
        {children}
        {/* Screen readers: the one place short messages are spoken from (app/a11y/announce.ts). */}
        <Announcer />
      </body>
    </html>
  );
}
