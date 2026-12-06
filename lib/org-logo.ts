// Organization logos: uploaded to a public storage bucket, or a pasted image URL.

export const ORG_LOGO = {
  bucket: "org-logos",
  maxBytes: 512 * 1024,
  types: ["image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml"],
  accept: ".png,.jpg,.jpeg,.webp,.gif,.svg",
} as const;

export const isLogoType = (type: string) => (ORG_LOGO.types as readonly string[]).includes(type);

/** A pasted logo URL must be https. */
export function isLogoUrl(url: string): boolean {
  try {
    return new URL(url).protocol === "https:" && url.length <= 2048;
  } catch {
    return false;
  }
}
