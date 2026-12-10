"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "../lib/supabase";

export default function Nav() {
  const [user, setUser] = useState(null);
  const router = useRouter();
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setUser(data.session?.user || null));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) =>
      setUser(session?.user || null)
    );
    return () => sub.subscription.unsubscribe();
  }, []);
  const signOut = async () => {
    await supabase.auth.signOut();
    router.push("/");
  };
  return (
    <header className="nav">
      <Link href="/" className="brand">
        <span className="mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 4.8v14.4c0 .9 1 1.5 1.8 1L20 13a1.2 1.2 0 0 0 0-2L7.8 3.9C7 3.4 6 3.9 6 4.8Z" /></svg>
        </span>
        Sideline<em>Reel</em>
      </Link>
      <nav className="navlinks">
        {user ? (
          <>
            <Link href="/dashboard">My reels</Link>
            <Link href="/live" className="btn small">● Go Live</Link>
            <Link href="/upload" className="btn small">+ Upload game</Link>
            <span className="userchip">{user.email}</span>
            <button className="btn small ghost" onClick={signOut}>Sign out</button>
          </>
        ) : (
          <>
            <Link href="/login">Sign in</Link>
            <Link href="/login" className="btn small">Get started</Link>
          </>
        )}
      </nav>
    </header>
  );
}
