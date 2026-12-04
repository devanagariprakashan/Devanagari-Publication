// What the admin upload widgets ask to have signed. A signature covers whatever is listed in it, and could also
// overwrite or delete files (public_id, overwrite, ...), so anything else is refused. To use a new upload option,
// such as a folder or cropping, allow its parameter here.
const ALLOWED: Record<string, (value: string, preset: string | undefined) => boolean> = {
  timestamp: (value) => /^\d{1,12}$/.test(value),
  source: (value) => /^[a-z0-9_]{1,20}$/i.test(value),
  upload_preset: (value, preset) => Boolean(preset) && value === preset,
};

/** The parameters, if every one of them is expected; otherwise the names of those that are not. */
export function checkParamsToSign(
  input: unknown,
  preset: string | undefined,
): { params: Record<string, string | number> } | { refused: string[] } {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { refused: [] };
  const entries = Object.entries(input);
  const refused = entries
    .filter(([key, value]) => {
      if (typeof value !== "string" && typeof value !== "number") return true;
      return !Object.hasOwn(ALLOWED, key) || !ALLOWED[key](String(value), preset);
    })
    .map(([key]) => key);
  if (refused.length || !entries.some(([key]) => key === "timestamp")) return { refused };
  return { params: Object.fromEntries(entries) as Record<string, string | number> };
}
