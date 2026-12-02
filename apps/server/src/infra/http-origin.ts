export function isAllowedOrigin(
  origin: string | undefined,
  localPort?: number,
): boolean {
  if (!origin) return false;
  const extra = (process.env.WS_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (extra.includes(origin)) return true;
  try {
    const url = new URL(origin);
    const originPort = url.port
      ? Number(url.port)
      : url.protocol === "https:"
        ? 443
        : 80;
    return (
      (url.hostname === "127.0.0.1" || url.hostname === "localhost") &&
      (url.protocol === "http:" || url.protocol === "https:") &&
      (localPort === undefined || originPort === localPort)
    );
  } catch {
    return false;
  }
}
