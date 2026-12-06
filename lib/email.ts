// Email address helpers, safe on client and server.

export const normalizeEmail = (email: string) => email.trim().toLowerCase();
export const isEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

/** Splits pasted or typed text ("a@x.com, b@y.com; c@z.com") into normalized addresses. */
export const splitEmails = (text: string) => text.split(/[\s,;]+/).map(normalizeEmail).filter(Boolean);

/** Most addresses one invite can carry (checked on the server too). */
export const MAX_INVITE_EMAILS = 50;
