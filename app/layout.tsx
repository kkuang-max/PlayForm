import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";
import Announcer from "./a11y/Announcer";

// Design system v2: IBM Plex Sans for reading, Plex Mono for numbers, steps and kickers.
const plexSans = IBM_Plex_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-sans" });
const plexMono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: "Stride One — Interactive Exhibit",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${plexSans.variable} ${plexMono.variable}`}>
      <body>
        {children}
        {/* Screen readers: the one place short messages are spoken from (app/a11y/announce.ts). */}
        <Announcer />
      </body>
    </html>
  );
}
