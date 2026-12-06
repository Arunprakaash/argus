import { initials } from "@/lib/people";

/** A person's photo, or their initials. */
export default function Avatar({ name, email, url, size = "md" }: { name?: string | null; email?: string | null; url?: string | null; size?: "md" | "sm" | "xs" }) {
  return (
    <span className={`av${size === "md" ? "" : ` av-${size}`}`} aria-hidden>
      {url ? <img src={url} alt="" referrerPolicy="no-referrer" /> : initials({ name, email })}
    </span>
  );
}
