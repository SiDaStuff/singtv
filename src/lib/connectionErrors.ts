export interface ConnectionError {
  heading: string;
  message: string;
  detail: string;
}

/** Only a failure of the current embed document is fatal, never an ad/image. */
export function frameConnectionError(detail: unknown, frameUrl: string): ConnectionError | null {
  if (!detail || typeof detail !== "object") return null;
  const error = detail as Record<string, unknown>;
  if (typeof error.url !== "string" || typeof error.errorCode !== "number" ||
      typeof error.description !== "string") return null;
  try {
    const failed = new URL(error.url);
    const expected = new URL(frameUrl);
    failed.hash = "";
    expected.hash = "";
    if (failed.href !== expected.href) return null;
    const secure = error.errorCode === -11 || /SSL|CERTIFICATE|ERR_CERT_/i.test(error.description);
    return {
      heading: secure ? "Secure connection failed" : "Player connection failed",
      message: secure ? "The player could not establish a secure connection. Try another player or a different network."
        : "The player could not be reached. Try again or choose another player.",
      detail: `${failed.hostname} · ${error.description.slice(0, 180)}`,
    };
  } catch {
    return null;
  }
}
