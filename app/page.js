import Link from "next/link";
import SampleGame from "../components/SampleGame";

// The landing page, per the PRD: introduce the product in one breath,
// show ONE sample game (full game → its reels → sharing mockup),
// then Free-vs-Premium pricing. Nothing else — no gallery, no
// discovery, no extra marketing sections.
export default function Home() {
  return (
    <div>
      {/* ---------- intro ---------- */}
      <section className="hero" style={{ paddingBottom: 0 }}>
        <span className="eyebrow">AI highlight reels for youth sports</span>
        <h1 style={{ marginTop: 14, maxWidth: 720 }}>
          Every kid&rsquo;s best moments. <span className="hl">None of the scrubbing.</span>
        </h1>
        <p className="lede" style={{ maxWidth: 640 }}>
          Upload one full game video. The AI finds the scores — every goal, basket, and
          point — spots the player in each one, and cuts a game reel for the team plus a personal reel for every kid —
          ready to send to families by email.
        </p>
        <p className="muted" style={{ maxWidth: 640 }}>
          We analyze the <strong>first 30 minutes</strong> of your game on Free, and the
          <strong> full game (up to 3 hours)</strong> on Premium. Upload the full game if
          you like — your reels are built from the footage your plan covers.
        </p>
        <div className="row">
          <Link href="/upload" className="btn">Upload a game — it&rsquo;s free</Link>
          <a href="#sample-game" className="btn ghost">See the sample game</a>
        </div>
      </section>

      {/* ---------- the one sample story ---------- */}
      <SampleGame />

      {/* ---------- pricing ---------- */}
      <section className="section">
        <div className="sectionHead">
          <span className="eyebrow">Pricing</span>
          <h2 style={{ marginTop: 10 }}>Free to try. Premium when it clicks.</h2>
        </div>
        <div className="sampleGrid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))" }}>
          <div className="card">
            <div className="cardBody" style={{ paddingTop: 18 }}>
              <span className="badge">Free</span>
              <h3 style={{ margin: "10px 0 4px", textTransform: "uppercase" }}>$0</h3>
              <p className="muted" style={{ marginTop: 0 }}>
                1 game upload a month (under 30 minutes) · AI game reel for the whole team ·
                player reels generated as a locked preview · share the game reel with up to
                3 people.
              </p>
              <Link href="/login" className="btn ghost">Start free</Link>
            </div>
          </div>
          <div className="card" style={{ borderColor: "var(--volt)" }}>
            <div className="cardBody" style={{ paddingTop: 18 }}>
              <span className="badge volt">★ Premium</span>
              <h3 style={{ margin: "10px 0 4px", textTransform: "uppercase" }}>$20 / month</h3>
              <p className="muted" style={{ marginTop: 0 }}>
                Unlimited uploads of full games up to 3 hours, fully analyzed · individual
                player reels unlocked · share any reel with as many families as you like.
              </p>
              <Link href="/login" className="btn">Go Premium</Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
