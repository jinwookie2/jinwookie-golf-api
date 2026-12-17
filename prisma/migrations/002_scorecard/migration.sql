-- CreateTable
CREATE TABLE "Hole" (
    "courseId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "par" INTEGER NOT NULL,
    "strokeIndex" INTEGER NOT NULL,

    CONSTRAINT "Hole_pkey" PRIMARY KEY ("courseId","number")
);

-- CreateTable
CREATE TABLE "Tee" (
    "courseId" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "rating" DOUBLE PRECISION,
    "slope" INTEGER,

    CONSTRAINT "Tee_pkey" PRIMARY KEY ("courseId","color")
);

-- CreateTable
CREATE TABLE "TeeHole" (
    "courseId" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "yards" INTEGER NOT NULL,

    CONSTRAINT "TeeHole_pkey" PRIMARY KEY ("courseId","color","number")
);

-- AddForeignKey
ALTER TABLE "Hole" ADD CONSTRAINT "Hole_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tee" ADD CONSTRAINT "Tee_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeeHole" ADD CONSTRAINT "TeeHole_courseId_number_fkey" FOREIGN KEY ("courseId", "number") REFERENCES "Hole"("courseId", "number") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeeHole" ADD CONSTRAINT "TeeHole_courseId_color_fkey" FOREIGN KEY ("courseId", "color") REFERENCES "Tee"("courseId", "color") ON DELETE RESTRICT ON UPDATE CASCADE;

