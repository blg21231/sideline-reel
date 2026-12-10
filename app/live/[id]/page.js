import LiveWatch from "./LiveWatch";

// A livestream's public watch page, reached by the link the coach
// emails to families. The stream id is unguessable and is the only
// credential — there is no account or session here. noindex: this
// page must never be discoverable.
export const metadata = {
  title: "Watch live — SidelineReel",
  robots: { index: false, follow: false },
};

export default async function LivePage({ params }) {
  const { id } = await params;
  return <LiveWatch id={id} />;
}
