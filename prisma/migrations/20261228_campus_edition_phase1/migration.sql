-- CreateEnum
CREATE TYPE "CampusRoleType" AS ENUM ('FACULTY', 'COLLEGE_ADMIN');

-- CreateEnum
CREATE TYPE "CampusLeagueStatus" AS ENUM ('DRAFT', 'ACTIVE', 'COMPLETED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "CampusPaymentStatus" AS ENUM ('PENDING', 'CONFIRMED', 'WAIVED', 'REFUNDED');

-- CreateTable
CREATE TABLE "College" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "city" TEXT,
    "website" TEXT,
    "contactName" TEXT,
    "contactEmail" TEXT,
    "allowedEmailDomains" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "College_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CampusLeague" (
    "id" TEXT NOT NULL,
    "collegeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "packageName" TEXT NOT NULL DEFAULT 'Campus League Starter',
    "priceInr" INTEGER NOT NULL DEFAULT 10000,
    "maxStudents" INTEGER NOT NULL DEFAULT 100,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "status" "CampusLeagueStatus" NOT NULL DEFAULT 'DRAFT',
    "paymentStatus" "CampusPaymentStatus" NOT NULL DEFAULT 'PENDING',
    "paymentConfirmedAt" TIMESTAMP(3),
    "paymentNote" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CampusLeague_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CampusRole" (
    "id" TEXT NOT NULL,
    "collegeId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "CampusRoleType" NOT NULL,
    "assignedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CampusRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeagueInvite" (
    "id" TEXT NOT NULL,
    "leagueId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT,
    "createdById" TEXT NOT NULL,
    "maxUses" INTEGER,
    "usesCount" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeagueInvite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeagueEnrollment" (
    "id" TEXT NOT NULL,
    "leagueId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "inviteId" TEXT,
    "rollNumber" TEXT,
    "department" TEXT,
    "consentShareWithFaculty" BOOLEAN NOT NULL DEFAULT false,
    "consentAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "enrolledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeagueEnrollment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "College_slug_key" ON "College"("slug");

-- CreateIndex
CREATE INDEX "College_isActive_idx" ON "College"("isActive");

-- CreateIndex
CREATE INDEX "College_createdById_idx" ON "College"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "CampusLeague_slug_key" ON "CampusLeague"("slug");

-- CreateIndex
CREATE INDEX "CampusLeague_collegeId_status_idx" ON "CampusLeague"("collegeId", "status");

-- CreateIndex
CREATE INDEX "CampusLeague_status_startAt_endAt_idx" ON "CampusLeague"("status", "startAt", "endAt");

-- CreateIndex
CREATE INDEX "CampusLeague_paymentStatus_idx" ON "CampusLeague"("paymentStatus");

-- CreateIndex
CREATE INDEX "CampusRole_userId_idx" ON "CampusRole"("userId");

-- CreateIndex
CREATE INDEX "CampusRole_collegeId_role_idx" ON "CampusRole"("collegeId", "role");

-- CreateIndex
CREATE UNIQUE INDEX "CampusRole_collegeId_userId_key" ON "CampusRole"("collegeId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "LeagueInvite_code_key" ON "LeagueInvite"("code");

-- CreateIndex
CREATE INDEX "LeagueInvite_leagueId_isActive_idx" ON "LeagueInvite"("leagueId", "isActive");

-- CreateIndex
CREATE INDEX "LeagueInvite_expiresAt_idx" ON "LeagueInvite"("expiresAt");

-- CreateIndex
CREATE INDEX "LeagueEnrollment_userId_idx" ON "LeagueEnrollment"("userId");

-- CreateIndex
CREATE INDEX "LeagueEnrollment_leagueId_isActive_idx" ON "LeagueEnrollment"("leagueId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "LeagueEnrollment_leagueId_userId_key" ON "LeagueEnrollment"("leagueId", "userId");

-- AddForeignKey
ALTER TABLE "College" ADD CONSTRAINT "College_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampusLeague" ADD CONSTRAINT "CampusLeague_collegeId_fkey" FOREIGN KEY ("collegeId") REFERENCES "College"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampusLeague" ADD CONSTRAINT "CampusLeague_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampusRole" ADD CONSTRAINT "CampusRole_collegeId_fkey" FOREIGN KEY ("collegeId") REFERENCES "College"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampusRole" ADD CONSTRAINT "CampusRole_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampusRole" ADD CONSTRAINT "CampusRole_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeagueInvite" ADD CONSTRAINT "LeagueInvite_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "CampusLeague"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeagueInvite" ADD CONSTRAINT "LeagueInvite_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeagueEnrollment" ADD CONSTRAINT "LeagueEnrollment_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "CampusLeague"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeagueEnrollment" ADD CONSTRAINT "LeagueEnrollment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeagueEnrollment" ADD CONSTRAINT "LeagueEnrollment_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "LeagueInvite"("id") ON DELETE SET NULL ON UPDATE CASCADE;

