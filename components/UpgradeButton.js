"use client";
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { api } from "../lib/api";

// The Premium upgrade action. When the Stripe Payment Link is
// configured (backend env STRIPE_PAYMENT_LINK_URL), it links out to
// Stripe checkout with client_reference_id = the user's id, so the
// webhook can activate exactly this account. When Stripe isn't
// connected yet, it says so plainly instead of faking a checkout.
export default function UpgradeButton({ className = "btn", children = "Upgrade to Premium" }) {
  const [href, setHref] = useState(null);
  const [note, setNote] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const [me, { data }] = await Promise.all([api("/me"), supabase.auth.getSession()]);
        const uid = data.session?.user?.id;
        const email = data.session?.user?.email || "";
        if (me?.stripe?.paymentLink && uid) {
          const sep = me.stripe.paymentLink.includes("?") ? "&" : "?";
          setHref(
            `${me.stripe.paymentLink}${sep}client_reference_id=${uid}` +
              (email ? `&prefilled_email=${encodeURIComponent(email)}` : "")
          );
        }
      } catch {
        /* tier info unavailable — the note path covers it */
      }
    })();
  }, []);

  if (href) {
    return (
      <a className={className} href={href} target="_blank" rel="noreferrer">
        {children}
      </a>
    );
  }
  return (
    <span style={{ display: "inline-flex", flexDirection: "column", gap: 6 }}>
      <button
        className={className}
        type="button"
        onClick={() => setNote("Premium checkout (Stripe) isn't connected yet — Premium is currently activated manually. Nothing was charged.")}
      >
        {children}
      </button>
      {note && <span className="muted" style={{ fontSize: 12.5 }}>{note}</span>}
    </span>
  );
}
