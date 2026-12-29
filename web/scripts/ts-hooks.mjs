// Node resolver hook: extensionless relative imports get .ts, and the "@/" alias maps to web/.
import { pathToFileURL } from "node:url";
import { dirname, join, resolve as pathResolve } from "node:path";

const webRoot = pathResolve(dirname(new URL(import.meta.url).pathname), "..");

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    const base = specifier.slice(2);
    const file = /\.[cm]?[jt]sx?$/.test(base) ? base : base + ".ts";
    return nextResolve(pathToFileURL(join(webRoot, file)).href, context);
  }
  if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\.[cm]?[jt]sx?$/.test(specifier)) {
    try {
      return await nextResolve(specifier + ".ts", context);
    } catch {
      /* fall through */
    }
  }
  return nextResolve(specifier, context);
}
