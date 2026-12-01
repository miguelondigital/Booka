-- AlterTable
ALTER TABLE "Club" ADD COLUMN     "genre" TEXT,
ADD COLUMN     "listed" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "Club_listed_createdAt_idx" ON "Club"("listed", "createdAt");
