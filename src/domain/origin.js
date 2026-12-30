// Accept a canonical HTTPS DNS origin only. Pairing still compares the entire origin.
export function isConsoleOrigin(origin) {
  if (typeof origin !== "string" || origin.length > 261) return false;
  try {
    const url = new URL(origin);
    return (
      url.protocol === "https:" &&
      origin === url.origin &&
      !url.port &&
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(
        url.hostname,
      )
    );
  } catch {
    return false;
  }
}
