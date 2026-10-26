-- CreateTable
CREATE TABLE "Reaction" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "threadId" TEXT,
    "postId" TEXT,
    "emoji" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Reaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Reaction_threadId_idx" ON "Reaction"("threadId");

-- CreateIndex
CREATE INDEX "Reaction_postId_idx" ON "Reaction"("postId");

-- CreateIndex
CREATE UNIQUE INDEX "Reaction_memberId_threadId_emoji_key" ON "Reaction"("memberId", "threadId", "emoji");

-- CreateIndex
CREATE UNIQUE INDEX "Reaction_memberId_postId_emoji_key" ON "Reaction"("memberId", "postId", "emoji");

-- AddForeignKey
ALTER TABLE "Reaction" ADD CONSTRAINT "Reaction_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reaction" ADD CONSTRAINT "Reaction_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "Thread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reaction" ADD CONSTRAINT "Reaction_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A reaction belongs to exactly one thread or one reply.
ALTER TABLE "Reaction" ADD CONSTRAINT "Reaction_one_target" CHECK (("threadId" IS NULL) <> ("postId" IS NULL));
