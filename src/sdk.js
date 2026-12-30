// Public adapter API. Providers supply structured data, never browser operations.
import { createApp } from "./app.js";
export function defineProvider(provider) {
  if (
    typeof provider?.connection !== "function" ||
    typeof provider.invoke !== "function"
  )
    throw TypeError("Provider must implement connection() and invoke()");
  return Object.freeze({
    connection: () => provider.connection(),
    invoke: (...args) => provider.invoke(...args),
  });
}
export async function startRunner({
  provider,
  dir = process.env.DATA_DIR || ".data",
  port = Number(process.env.PORT || 4317),
} = {}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error("Invalid Runner port");
  const app = createApp({
    port,
    dir,
    provider: provider ? defineProvider(provider) : undefined,
  });
  const url = await app.listen({ port, host: "127.0.0.1" });
  return { url, close: () => app.close() };
}
