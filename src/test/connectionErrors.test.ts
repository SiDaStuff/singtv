import { describe, expect, it } from "vitest";
import { frameConnectionError } from "../lib/connectionErrors";

const url = "https://keepfast.st/embed/movie?imdb=tt0133093";
const error = { url, errorCode: -11, description: "net::ERR_SSL_PROTOCOL_ERROR" };

describe("native player connection errors", () => {
  it("shows TLS failures for the active iframe document", () => {
    expect(frameConnectionError(error, url)).toMatchObject({
      heading: "Secure connection failed", detail: "keepfast.st · net::ERR_SSL_PROTOCOL_ERROR",
    });
  });
  it("does not interrupt playback for failed ads, assets or a previous player", () => {
    expect(frameConnectionError({ ...error, url: "https://ads.example/ad.js" }, url)).toBeNull();
    expect(frameConnectionError({ ...error, url: "https://keepfast.st/logo.png" }, url)).toBeNull();
    expect(frameConnectionError(error, "https://vidfast.vc/movie/tt0133093")).toBeNull();
  });
  it("rejects malformed events and reports non-TLS connection failures separately", () => {
    expect(frameConnectionError(null, url)).toBeNull();
    expect(frameConnectionError({ errorCode: -11 }, url)).toBeNull();
    expect(frameConnectionError({ ...error, url: "not a URL" }, url)).toBeNull();
    expect(frameConnectionError({ ...error, errorCode: -2, description: "net::ERR_NAME_NOT_RESOLVED" }, url)?.heading)
      .toBe("Player connection failed");
  });
});
