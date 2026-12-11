import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { searchTitles, getTitleDetails, getSeasonEpisodes } from "../lib/omdb";

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("OMDb service", () => {
  it("searches with s and page parameters", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        Response: "True",
        Search: [{ imdbID: "tt0117731", Title: "Trapped in the Sky", Year: "1965", Type: "series", Poster: "https://example.com/p.jpg" }],
        totalResults: "1",
      })
    );
    const result = await searchTitles("trapped", 1);
    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.origin + url.pathname).toBe("https://www.omdbapi.com/");
    expect(url.searchParams.get("s")).toBe("trapped");
    expect(url.searchParams.get("page")).toBe("1");
    expect(url.protocol).toBe("https:");
    expect(result.titles).toHaveLength(1);
    expect(result.titles[0]!.title).toBe("Trapped in the Sky");
    expect(result.hasMore).toBe(false);
  });

  it("normalizes N/A fields to null / empty arrays", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        Response: "True",
        imdbID: "tt123",
        Title: "Sample",
        Year: "N/A",
        Type: "movie",
        Poster: "N/A",
        Runtime: "N/A",
        Genre: "N/A",
        Director: "N/A",
        Actors: "N/A",
        Plot: "N/A",
        imdbRating: "N/A",
      })
    );
    const d = await getTitleDetails("tt123");
    expect(d.year).toBeNull();
    expect(d.posterUrl).toBeNull();
    expect(d.runtime).toBeNull();
    expect(d.genres).toEqual([]);
    expect(d.cast).toEqual([]);
    expect(d.plot).toBeNull();
    expect(d.rating).toBeNull();
  });

  it("maps OMDb API errors to an api-kind error", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ Response: "False", Error: "Movie not found!" }));
    await expect(searchTitles("zzzz", 1)).rejects.toMatchObject({ kind: "api", message: "Movie not found!" });
  });

  it("maps HTTP failure to a network-kind error", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({}, 500));
    await expect(searchTitles("x", 1)).rejects.toMatchObject({ kind: "network", status: 500 });
  });

  it("maps malformed JSON to a parse-kind error", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => { throw new Error("bad"); } } as unknown as Response);
    await expect(getTitleDetails("tt1")).rejects.toMatchObject({ kind: "parse" });
  });

  it("rejects insecure (http) poster URLs", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        Response: "True",
        Search: [{ imdbID: "tt1", Title: "Old Poster", Poster: "http://example.com/p.jpg" }],
        totalResults: "1",
      })
    );
    const r = await searchTitles("old", 1);
    expect(r.titles[0]!.posterUrl).toBeNull();
  });

  it("details request uses i and plot=full", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ Response: "True", imdbID: "tt1", Title: "X", Type: "movie", totalSeasons: "3" })
    );
    await getTitleDetails("tt1");
    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.searchParams.get("i")).toBe("tt1");
    expect(url.searchParams.get("plot")).toBe("full");
  });

  it("returns empty result for blank query without fetching", async () => {
    const r = await searchTitles("   ", 1);
    expect(r.titles).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("OMDb season endpoint", () => {
  it("fetches episodes with i and Season params, mapping titles", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        Response: "True",
        Episodes: [
          { Title: "Pilot", Episode: "1", imdbID: "tt0959619" },
          { Title: "Cat's in the Bag…", Episode: "2", imdbID: "tt0959620" },
        ],
      })
    );
    const eps = await getSeasonEpisodes("tt0903747", 1);
    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.searchParams.get("i")).toBe("tt0903747");
    expect(url.searchParams.get("Season")).toBe("1");
    expect(eps).toEqual([
      { episode: 1, title: "Pilot", imdbId: "tt0959619" },
      { episode: 2, title: "Cat's in the Bag…", imdbId: "tt0959620" },
    ]);
  });

  it("caches season fetches in memory", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ Response: "True", Episodes: [{ Title: "Pilot", Episode: "1", imdbID: "tt1" }] })
    );
    await getSeasonEpisodes("ttX", 2);
    await getSeasonEpisodes("ttX", 2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("treats 'season not found' as an empty list, not an error", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ Response: "False", Error: "Series or season not found!" }));
    const eps = await getSeasonEpisodes("ttX", 99);
    expect(eps).toEqual([]);
  });

  it("throws parse error when Episodes array is missing", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ Response: "True" }));
    await expect(getSeasonEpisodes("ttX", 3)).rejects.toMatchObject({ kind: "parse" });
  });
});
