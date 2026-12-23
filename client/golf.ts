// Source of truth: jinwookie-golf-api/client/golf.ts. Sync with client/sync.sh.
export type Club = {
  id: string;
  name: string;
  carry: number | null;
  loft: number | null;
};
export type Mark = {
  lat: number;
  lng: number;
  at: string;
  accuracyMeters: number;
  estimated?: true;
  club: Pick<Club, "id" | "name"> | null;
};
export type ScoreInput = {
  strokes: number;
  drive: string | null;
  gir: boolean | null;
  girMiss?: "left" | "right" | "short" | "long" | null;
  putts: number | null;
  chips: number | null;
  greensideBunkerShots: number | null;
  penalties: number | null;
};
export type Start = { courseId: string; color: string; playedOn: string };
export type RoundData = Start & {
  finished: boolean;
  scores: { number: number; score: ScoreInput }[];
  tracks: { number: number; marks: Mark[] }[];
};
export type RoundEntry = Start & {
  id: string;
  version: string;
  finished: boolean;
  summary: { holesPlayed: number; strokes: number; toPar: number };
};
export type Round = RoundEntry & {
  scoreVersion: string;
  scores: (ScoreInput & { number: number; par: number })[];
};
export type RequestOptions = {
  method: "GET" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  ifMatch?: string;
};
export type Transport<T> = (
  path: string,
  options: RequestOptions,
) => Promise<T>;

export function newRoundId(uuid: () => string) {
  const time = Date.now().toString(16).padStart(12, "0");
  return time.slice(0, 8) + "-" + time.slice(8) + "-7" + uuid().slice(15);
}
function roundPath(id: string) {
  if (typeof id !== "string" || !/^[a-zA-Z0-9-]+$/.test(id))
    throw Error("Invalid round ID");
  return "/api/rounds/" + id;
}
function shotPath(id: string, hole: number) {
  if (!Number.isInteger(hole) || hole < 1 || hole > 18)
    throw Error("Invalid hole");
  return roundPath(id) + "/holes/" + hole + "/shots";
}
export const catalogPath = "/api/courses/catalog";
export function golfClient<T>(send: Transport<T>) {
  return {
    rounds: {
      list: (before?: string | null) =>
        send(
          "/api/rounds" +
            (before ? "?before=" + encodeURIComponent(before) : ""),
          { method: "GET" },
        ),
      get: (id: string) => send(roundPath(id), { method: "GET" }),
      save: (id: string, expected: string | null, data: RoundData) =>
        send(roundPath(id), { method: "PUT", body: { ...data, expected } }),
      patch: (
        id: string,
        expected: string,
        change: { number: number; score: ScoreInput } | { finished: true },
      ) => send(roundPath(id), { method: "PATCH", body: { expected, change } }),
      remove: (id: string, version: string) => {
        if (typeof version !== "string" || !/^[a-zA-Z0-9]+$/.test(version))
          throw Error("Missing round version");
        return send(roundPath(id), {
          method: "DELETE",
          ifMatch: '"' + version + '"',
        });
      },
    },
    shots: {
      get: (id: string, hole: number) =>
        send(shotPath(id, hole), { method: "GET" }),
      save: (
        id: string,
        hole: number,
        track: { revision: number; marks: Mark[] },
      ) =>
        send(shotPath(id, hole), {
          method: "PUT",
          body: { revision: track.revision, marks: track.marks },
        }),
    },
    bag: {
      get: () => send("/api/bag", { method: "GET" }),
      save: (clubs: Club[], expected: Club[] | null) =>
        send("/api/bag", { method: "PUT", body: { clubs, expected } }),
    },
  };
}
