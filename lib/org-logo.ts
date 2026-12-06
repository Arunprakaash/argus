// Organization logos: uploaded to a public storage bucket we host, so they never break.

export const ORG_LOGO = {
  bucket: "org-logos",
  maxBytes: 512 * 1024,
  types: ["image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml"],
  accept: ".png,.jpg,.jpeg,.webp,.gif,.svg",
} as const;

export const isLogoType = (type: string) => (ORG_LOGO.types as readonly string[]).includes(type);
