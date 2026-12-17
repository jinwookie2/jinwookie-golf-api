-- CreateTable
CREATE TABLE "Round" (
    "id" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "playedOn" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "courseId" TEXT NOT NULL,
    "color" TEXT NOT NULL,

    CONSTRAINT "Round_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Score" (
    "roundId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "par" INTEGER NOT NULL,
    "strokes" INTEGER NOT NULL,
    "putts" INTEGER,
    "drive" TEXT,
    "gir" BOOLEAN,
    "chips" INTEGER,
    "greensideBunkerShots" INTEGER,
    "penalties" INTEGER,

    CONSTRAINT "Score_pkey" PRIMARY KEY ("roundId","number")
);

-- CreateIndex
CREATE INDEX "Round_owner_playedOn_idx" ON "Round"("owner", "playedOn");

-- AddForeignKey
ALTER TABLE "Round" ADD CONSTRAINT "Round_courseId_color_fkey" FOREIGN KEY ("courseId", "color") REFERENCES "Tee"("courseId", "color") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Score" ADD CONSTRAINT "Score_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "Round"("id") ON DELETE CASCADE ON UPDATE CASCADE;

