"use client";

import { GoogleLogo } from "./client-logos";

/** "Continue with Google", the same on every sign-in page. */
export default function GoogleButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="btn auth-google" onClick={onClick} disabled={disabled}>
      <GoogleLogo size={18} /> Continue with Google
    </button>
  );
}
