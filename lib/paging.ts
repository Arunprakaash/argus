// Paging constants shared by server queries and client tables. Kept in its own
// module so client components don't pull lib/data (server code) into the bundle.

/** Sessions per page on the dashboard. */
export const PAGE_SIZE = 9;
