import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Coastline Loop — Premium Driving Simulator",
  description: "A premium open-world coastal driving simulator in the browser: four-wheel tyre physics, live traffic, a bay causeway, a mountain tunnel and four camera modes.",
};

export const viewport: Viewport = {
  themeColor: "#05080b",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
