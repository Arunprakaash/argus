"use client";

import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { LogOutIcon } from "./icons";

export default function SignOutButton({ compact = false }: { compact?: boolean }) {
  const router = useRouter();
  async function signOut() {
    await supabaseBrowser().auth.signOut();
    router.push("/login");
    router.refresh();
  }
  if (compact) {
    return (
      <button type="button" className="side-toggle" onClick={signOut} aria-label="Sign out" title="Sign out">
        <LogOutIcon size={16} />
      </button>
    );
  }
  return (
    <button type="button" className="btn" onClick={signOut}>
      Sign out
    </button>
  );
}
