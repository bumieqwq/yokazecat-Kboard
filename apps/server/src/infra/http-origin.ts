export function parseCsvEnv(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

export function isAllowedOrigin(
  origin: string | undefined,
  localPort?: number,
): boolean {
  if (!origin) return false;
  const extra = [
    ...parseCsvEnv(process.env.WS_ALLOWED_ORIGINS),
    ...parseCsvEnv(process.env.CORS_ORIGINS),
  ];
  if (extra.includes("*") || extra.includes(origin)) return true;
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

export function isAllowedCorsOrigin(origin: string | undefined): boolean {
  if (!origin) return false;
  const allowed = parseCsvEnv(process.env.CORS_ORIGINS);
  return allowed.includes("*") || allowed.includes(origin);
}
