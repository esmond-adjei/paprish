import type { Metadata } from "next";
import { IBM_Plex_Mono, Inter, Source_Serif_4 } from "next/font/google";
import type { ReactNode } from "react";
import "katex/dist/katex.min.css";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-plex-mono",
  display: "swap",
});
const sourceSerif = Source_Serif_4({
  subsets: ["latin"],
  variable: "--font-source-serif",
  display: "swap",
});

// No title here: a paper names the window itself, and a title set here would cover it on every visit.
export const metadata: Metadata = {
  description: "Research papers as interactive, verifiable maps.",
};

// Runs before the first paint, so a chosen look or theme never flashes the default first.
const EARLY = `try{var r=document.documentElement,l=JSON.parse(localStorage.getItem("paprish.look")||"{}"),d={corners:"soft",font:"inter",accent:"cobalt",tint:"neutral",motion:"full"};for(var k in d)if(typeof l[k]==="string"&&l[k]!==d[k]&&/^[a-z]+$/.test(l[k]))r.dataset[k]=l[k];var t=localStorage.getItem("paprish.theme");if(t==="light"||t==="dark")r.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${plexMono.variable} ${sourceSerif.variable}`}
      suppressHydrationWarning
    >
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: a fixed script of ours, no user input */}
        <script dangerouslySetInnerHTML={{ __html: EARLY }} />
      </head>
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
