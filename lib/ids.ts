const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Row ids are UUIDs; check one before it reaches a query (a malformed id is a 400, not a database error). */
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
