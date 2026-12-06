// Tool execution errors (isError: true) the model can act on. Each says what
// went wrong and what to do next.

export class ToolError extends Error {}

export const notFound = (what: string, id: string, nextTool: string) =>
  new ToolError(`No ${what} with id ${id}. Use ${nextTool} to find ${what} ids.`);

export const invalid = (message: string) => new ToolError(message);

export const rateLimited = (perMinute: number) =>
  new ToolError(`Rate limit reached (${perMinute} calls a minute). Wait a minute and try again.`);
