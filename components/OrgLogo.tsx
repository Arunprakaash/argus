import { initials } from "@/lib/people";

/**
 * An organization's logo on a white tile (logos are drawn for light
 * backgrounds, so they stay legible in dark mode), or its initial.
 */
export default function OrgLogo({ name, url, size = "sm" }: { name: string; url: string | null; size?: "sm" | "lg" }) {
  return (
    <span className={`org-logo org-logo-${size}${url ? " img" : ""}`} aria-hidden>
      {url ? <img src={url} alt="" referrerPolicy="no-referrer" /> : initials({ name }).slice(0, 1)}
    </span>
  );
}
