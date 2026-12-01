import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import Announcer from "./a11y/Announcer";

const inter = Inter({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-inter" });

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
