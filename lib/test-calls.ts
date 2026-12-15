// Test calls (the agent profile's testCallers) stay out of the Sessions list
// unless the viewer turns them on or searches by name. Client-safe.
import type { SessionFilters } from "./saved-views-shape";

/** The URL value that turns test calls on. */
export const SHOW_TEST_CALLS = "show";

/** Whether the Sessions list includes test calls for these filters. A name
 *  search includes them, so searching for a test caller finds it. */
export const showTestCalls = (f: SessionFilters): boolean => f.tests === SHOW_TEST_CALLS || !!f.q?.trim();
