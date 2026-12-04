import { Barlow, Barlow_Condensed } from "next/font/google";
import Nav from "../components/Nav";
import "./globals.css";

const barlow = Barlow({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-barlow" });
const barlowCondensed = Barlow_Condensed({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-barlow-condensed" });

export const metadata = {
  title: "SidelineReel — Every kid's best moments, found by AI",
  description:
    "Upload a full game video and SidelineReel's AI finds the scores — goals, baskets, points — and the player in each one: a game reel for the team and a personal reel for every kid, ready to email to families.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${barlow.variable} ${barlowCondensed.variable}`}>
      <body>
        <Nav />
        <main className="wrap">{children}</main>
        <footer className="siteFooter">
          <div className="inner">
            <div>
              <span className="brand" style={{ fontSize: 21 }}>
                <span className="mark" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 4.8v14.4c0 .9 1 1.5 1.8 1L20 13a1.2 1.2 0 0 0 0-2L7.8 3.9C7 3.4 6 3.9 6 4.8Z" /></svg>
                </span>
                Sideline<em>Reel</em>
              </span>
              <p>
                Highlight reels for youth sports, built by AI. Upload the game,
                the AI finds the moments and the players in them, and you send
                the reels to your families — no editing software, no scrubbing
                through hours of film.
              </p>
            </div>
            <nav>
              <a href="/upload">Upload a game</a>
              <a href="/login">Sign in</a>
            </nav>
          </div>
        </footer>
      </body>
    </html>
  );
}
