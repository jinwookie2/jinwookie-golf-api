CREATE TABLE "ShotTrack" (
  "roundId" TEXT NOT NULL REFERENCES "Round"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "number" INTEGER NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "marks" JSONB NOT NULL,
  PRIMARY KEY ("roundId", "number")
);
