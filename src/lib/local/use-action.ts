/** Actions call Cloud database functions directly from the browser, so this just returns the function. */
export const useAction = <T extends (...args: never[]) => unknown>(fn: T): T => fn;
