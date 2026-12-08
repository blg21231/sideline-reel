"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { apiPublic, fmtTime } from "../lib/api";
import SegmentPlayer from "./SegmentPlayer";

// The PRD's landing-page sample — ONE story, told quietly:
// a real full game goes in (title + true duration), the AI finds
// moments across the whole match (the timeline under the player
// spans the full game), and out come the game reel and one
// individual reel per player — plus the email-sharing mockup.
// Data comes from GET /public/sample, which serves exactly this one
// designated game. There is no other public listing anywhere.
// Designed loading state for the sample section: the real section
// head (static copy) plus skeleton blocks shaped like the loaded
// layout — story blocks, the player, the timeline, the card grid —
// so the section holds its place from first paint instead of
// sitting empty (or jumping) while /public/sample is in flight.
function SampleSkeleton() {
  return (
    <section className="section" id="sample-game" aria-busy="true" aria-label="Loading the sample game">
      <div className="sectionHead">
        <span className="eyebrow">The sample game</span>
        <h2 style={{ marginTop: 10 }}>One full game in. A reel for the team, a reel for every kid.</h2>
        <p>
          This is a real game, processed start to finish by SidelineReel — no clips were
          pre-picked. Every score below passed two independent strict AI judging passes
          that count a play only when the ball is clearly seen going in — and only plays
          both passes agree on make the reel, so borderline plays are left out.
        </p>
      </div>

      <div className="sampleStory" aria-hidden="true">
        <div className="storyBlock">
          <span className="eyebrow">In — the full game</span>
          <div className="skel" style={{ height: 23, width: "82%" }} />
          <div className="skel" style={{ height: 14, width: "64%" }} />
        </div>
        <div className="storyArrow" aria-hidden="true">→</div>
        <div className="storyBlock">
          <span className="eyebrow">Out — what the AI cut</span>
          <div className="skel" style={{ height: 23, width: "88%" }} />
          <div className="skel" style={{ height: 14, width: "58%" }} />
        </div>
      </div>

      <div className="showcase" style={{ marginTop: 22 }} aria-hidden="true">
        <div className="skel skelPlayer" />
        <div className="timeline">
          <div className="track" />
        </div>
        <div className="skel" style={{ height: 40, width: 216, borderRadius: 999, marginTop: 8 }} />
      </div>

      <div className="sampleGrid" style={{ marginTop: 22 }} aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="card">
            <div className="posterwrap skel" style={{ borderRadius: 0 }} />
            <div className="cardBody">
              <div className="skel" style={{ height: 18, width: "62%" }} />
              <div className="skel" style={{ height: 13, width: "90%" }} />
              <div className="skel" style={{ height: 13, width: "72%" }} />
              <div className="skel" style={{ height: 32, width: 178, borderRadius: 999, marginTop: 8 }} />
            </div>
          </div>
        ))}
        <div className="card">
          <div className="cardBody" style={{ paddingTop: 18 }}>
            <div className="skel" style={{ height: 13, width: "46%" }} />
            <div className="skel" style={{ height: 24, width: "78%", marginTop: 6 }} />
            <div className="skel" style={{ height: 13, width: "92%" }} />
            <div className="skel" style={{ height: 13, width: "84%" }} />
            <div className="skel" style={{ height: 40, width: "100%", marginTop: 10 }} />
          </div>
        </div>
      </div>
    </section>
  );
}

export default function SampleGame() {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [emails, setEmails] = useState([]);
  const [input, setInput] = useState("");
  const [mockMsg, setMockMsg] = useState("");
  const [watching, setWatching] = useState(null);

  useEffect(() => {
    apiPublic("/public/sample").then(setData).catch(() => setFailed(true));
  }, []);

  if (!data) return failed ? null : <SampleSkeleton />;
  const { upload, gameReel, playerReels } = data;
  // The sample's scoring word, from the game itself: the reel holds
  // ONLY verified scoring plays, so the copy names them for what they
  // are in this sport.
  const titleText = `${upload?.title || ""} ${upload?.team_name || ""}`;
  const scoreWord = /basketball/i.test(titleText) ? "made baskets" : /soccer/i.test(titleText) ? "goals" : "scores";
  const scoreWordOne = scoreWord === "made baskets" ? "made basket" : scoreWord === "goals" ? "goal" : "score";
  const segments = (gameReel.segments || []).filter((s) => s.included !== false);
  const gameDur = Number(upload?.duration_s) || 0;
  const reelLen = segments.reduce((a, s) => a + (Number(s.end_s) - Number(s.start_s)), 0);
  const first = segments[0];
  const last = segments[segments.length - 1];

  const addEmail = () => {
    const v = input.trim().toLowerCase();
    if (!v) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return setMockMsg(`"${v}" doesn't look like an email address.`);
    setMockMsg("");
    if (!emails.includes(v)) setEmails([...emails, v]);
    setInput("");
  };
  const mockShare = () => {
    const list = input.trim() ? [...emails, input.trim().toLowerCase()] : emails;
    if (!list.length) return setMockMsg("Add a family email or two first — that's who the reel goes to.");
    setMockMsg(
      `That's the flow: in the live product, ${list.join(", ")} each get an email with a private link to this reel — the named recipients, and nobody else. ` +
        `There is no public link; the link in each email works only for that share. (This sample is a mockup, so nothing was actually sent.) ` +
        (list.length <= 3
          ? "On the Free plan you can share a game reel with up to 3 people; Premium shares any reel with everyone."
          : "More than 3 recipients — that's a Premium share. Free covers up to 3 people per game reel.")
    );
    setEmails(list);
    setInput("");
  };

  return (
    <section className="section" id="sample-game">
      <div className="sectionHead">
        <span className="eyebrow">The sample game</span>
        <h2 style={{ marginTop: 10 }}>One full game in. A reel for the team, a reel for every kid.</h2>
        <p>
          This is a real game, processed start to finish by SidelineReel — no clips were
          pre-picked. Every score below passed two independent strict AI judging passes
          that count a play only when the ball is clearly seen going in — and only plays
          both passes agree on make the reel, so borderline plays are left out.
        </p>
      </div>

      {/* ---------- before → after, at a glance ---------- */}
      <div className="sampleStory">
        <div className="storyBlock">
          <span className="eyebrow">In — the full game</span>
          <strong className="storyTitle">{upload.title}</strong>
          <span className="muted">
            Full game · {fmtTime(gameDur)} · the whole match, exactly as it was recorded
          </span>
        </div>
        <div className="storyArrow" aria-hidden="true">→</div>
        <div className="storyBlock">
          <span className="eyebrow">Out — what the AI cut</span>
          <strong className="storyTitle">
            Game reel · {fmtTime(reelLen)} · {segments.length}{" "}
            {segments.length === 1 ? scoreWordOne : scoreWord} from {fmtTime(gameDur)}
          </strong>
          <span className="muted">
            {playerReels.length > 0
              ? `Plus ${playerReels.length} individual player ${playerReels.length === 1 ? "reel" : "reels"} from the same game`
              : "Cut from the full game, start to finish"}
          </span>
        </div>
      </div>

      {/* ---------- the game reel, playable, on the whole-match timeline ---------- */}
      <div className="showcase" style={{ marginTop: 22 }}>
        <SegmentPlayer src={gameReel.playbackUrl} segments={segments} />
        {first && last && (
          <p className="muted" style={{ margin: "10px 4px 2px", fontSize: 14 }}>
            Every mark on the timeline is a verified {scoreWordOne} from the full game — the first at{" "}
            {fmtTime(Number(first.start_s))}, the last at {fmtTime(Number(last.start_s))}, with the
            final whistle at {fmtTime(gameDur)}.
          </p>
        )}
      </div>

      {/* ---------- the player reels + the sharing mockup ---------- */}
      <div className="sampleGrid" style={{ marginTop: 22 }}>
        {playerReels.map((p) => {
          const psegs = (p.segments || []).filter((s) => s.included !== false);
          const plen = psegs.reduce((a, s) => a + (Number(s.end_s) - Number(s.start_s)), 0);
          return (
            <div key={p.reel.id} className="card hoverable">
              <div className="posterwrap">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.reel.poster_url || data.samplePoster || "/hero.jpg"} alt="" className="poster" />
                <span className="playbadge" aria-hidden="true">▶</span>
                <span className="badge volt sampletag">Player reel</span>
              </div>
              <div className="cardBody">
                <strong>{p.reel.player_label || p.reel.title}</strong>
                <span className="muted">
                  {psegs.length} {psegs.length === 1 ? scoreWordOne : scoreWord} · {fmtTime(plen)} of
                  highlights — just this player, from the full {fmtTime(gameDur)} game. A Premium
                  feature for your own games.
                </span>
                <span className="row" style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    className="btn small ghost"
                    onClick={() => setWatching(watching === p.reel.id ? null : p.reel.id)}
                  >
                    {watching === p.reel.id ? "Hide player reel" : "▶ Watch this player reel"}
                  </button>
                </span>
                {watching === p.reel.id && (
                  <div style={{ marginTop: 12 }}>
                    <SegmentPlayer src={p.playbackUrl} segments={psegs} />
                  </div>
                )}
              </div>
            </div>
          );
        })}
        <div className="card">
          <div className="cardBody" style={{ paddingTop: 18 }}>
            <span className="eyebrow">Sharing, the way coaches do it</span>
            <h3 style={{ margin: "8px 0 6px", textTransform: "uppercase" }}>Send the game reel to the families</h3>
            <p className="muted" style={{ marginTop: 0 }}>
              Add the emails, hit share, and the reel is recorded as shared with exactly
              those families — no public link, ever. Try the mockup with the sample reel:
            </p>
            <div className="chips" style={{ marginBottom: 8 }}>
              {emails.map((e) => (
                <button
                  type="button"
                  key={e}
                  className="chip static on"
                  title="Remove"
                  onClick={() => setEmails(emails.filter((x) => x !== e))}
                >
                  {e} ✕
                </button>
              ))}
            </div>
            <div className="row">
              <input
                className="input"
                type="email"
                placeholder="family@example.com"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addEmail(); } }}
                style={{ flex: 1 }}
              />
              <button className="btn ghost" type="button" onClick={addEmail}>+ Add</button>
            </div>
            <button className="btn" type="button" style={{ width: "100%", marginTop: 12 }} onClick={mockShare}>
              Share the sample game reel
            </button>
            {mockMsg && <p className="notice" style={{ marginTop: 12 }}>{mockMsg}</p>}
          </div>
        </div>
      </div>

      <p className="muted" style={{ marginTop: 18, fontSize: 13 }}>
        Sample footage: “Bremen at Triton — 5th Grade Boys Basketball, 11-18-2019”, from the
        Triton Trojans&rsquo; YouTube channel, used as the demo sample. The full, unedited game
        is what was uploaded; the reels above are what came back.
      </p>
    </section>
  );
}
