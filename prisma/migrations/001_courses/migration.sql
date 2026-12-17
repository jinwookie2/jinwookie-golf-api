-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Course" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "municipality" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "operator" TEXT NOT NULL,
    "holes" INTEGER NOT NULL,
    "address" TEXT,
    "zip" TEXT,
    "phone" TEXT,
    "website" TEXT,

    CONSTRAINT "Course_pkey" PRIMARY KEY ("id")
);

