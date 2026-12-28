CREATE TABLE "HoleMap" (
  "courseId" TEXT NOT NULL,
  "number" INTEGER NOT NULL,
  "geometry" JSONB NOT NULL,
  PRIMARY KEY ("courseId", "number"),
  FOREIGN KEY ("courseId", "number") REFERENCES "Hole"("courseId", "number")
    ON DELETE CASCADE ON UPDATE CASCADE
);
