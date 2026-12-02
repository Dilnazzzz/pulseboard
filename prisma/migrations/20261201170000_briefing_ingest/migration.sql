-- Status becomes text so a report can be PENDING while it is saved,
-- then ACCEPTED, or REJECTED and safe to send again.
ALTER TABLE "IngestRequest" ALTER COLUMN "status" TYPE TEXT USING "status"::TEXT;
DROP TYPE "IngestStatus";

ALTER TABLE "IngestRequest" ADD COLUMN "payload" JSONB;
ALTER TABLE "IngestRequest" ADD COLUMN "eventCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "IngestRequest" ADD COLUMN "claimToken" TEXT;
ALTER TABLE "IngestRequest" ADD COLUMN "claimedAt" TIMESTAMP(3);

CREATE INDEX "IngestRequest_status_idx" ON "IngestRequest"("status");

CREATE TABLE "IngestReceipt" (
    "id" TEXT NOT NULL,
    "ingestId" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IngestReceipt_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "IngestReceipt_createdAt_idx" ON "IngestReceipt"("createdAt");
CREATE INDEX "IngestReceipt_outcome_createdAt_idx" ON "IngestReceipt"("outcome", "createdAt");
