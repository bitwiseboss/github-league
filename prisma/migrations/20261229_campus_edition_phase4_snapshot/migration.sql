-- CreateTable
CREATE TABLE "CampusLeagueSnapshot" (
    "id" TEXT NOT NULL,
    "leagueId" TEXT NOT NULL,
    "finalizedById" TEXT NOT NULL,
    "finalizedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "summaryJson" JSONB NOT NULL,
    "standingsJson" JSONB NOT NULL,

    CONSTRAINT "CampusLeagueSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CampusLeagueSnapshot_leagueId_key" ON "CampusLeagueSnapshot"("leagueId");

-- CreateIndex
CREATE INDEX "CampusLeagueSnapshot_finalizedAt_idx" ON "CampusLeagueSnapshot"("finalizedAt");

-- AddForeignKey
ALTER TABLE "CampusLeagueSnapshot" ADD CONSTRAINT "CampusLeagueSnapshot_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "CampusLeague"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampusLeagueSnapshot" ADD CONSTRAINT "CampusLeagueSnapshot_finalizedById_fkey" FOREIGN KEY ("finalizedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

