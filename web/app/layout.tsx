import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "car-sim — Realistic Driving Simulator",
  description:
    "A realistic car simulator built in Unreal Engine 5 with a Pacejka-based tire model on Chaos physics. Download on itch.io, compete on the global leaderboard.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="wrap nav">
          <a className="brand" href="/">
            <span className="dot" /> car-sim
          </a>
          <nav className="nav-links">
            <a href="/play">Play</a>
            <a href="/download">Download</a>
            <a href="/leaderboard">Leaderboard</a>
          </nav>
        </header>
        <main>{children}</main>
        <footer className="wrap">
          car-sim · Built with Unreal Engine 5 + Chaos · Distributed on itch.io · Web by Vercel
        </footer>
      </body>
    </html>
  );
}
