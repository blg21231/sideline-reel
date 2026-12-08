import ShareView from "./ShareView";

// A shared item, reached only by the private link in a share email.
// The per-share token in the URL is the credential — there is no
// account or session here, and nothing to enumerate: an unknown or
// revoked token gets the "no longer available" state. noindex: this
// page must never be discoverable.
export const metadata = {
  title: "Shared highlight — SidelineReel",
  robots: { index: false, follow: false },
};

export default async function SharedItemPage({ params }) {
  const { token } = await params;
  return <ShareView token={token} />;
}
