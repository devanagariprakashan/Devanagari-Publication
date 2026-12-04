// Used by both the browser and the server, so nothing here may read secrets or data.

export type Audience = "book" | "students" | "emails";

export type Student = {
  email: string;
  name: string;
  /** Their order numbers, so the admin can search by one. */
  orders: string;
};

// Exactly one address: no commas or spaces that could turn one entry into several.
export const ONE_EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

/** Typed addresses are for a handful of people; larger groups are chosen from the lists. */
export const MAX_TYPED_EMAILS = 200;

export function parseEmails(text: string) {
  const valid = new Set<string>();
  const invalid: string[] = [];
  for (const part of text.split(/[\s,;]+/).filter(Boolean)) {
    if (part.length <= 254 && ONE_EMAIL.test(part)) valid.add(part.toLowerCase());
    else invalid.push(part);
  }
  return { valid: [...valid], invalid };
}
