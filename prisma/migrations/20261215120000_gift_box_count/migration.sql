-- A customer can now choose one gift box for the whole order, or one box for each item, each with its own note card.
-- Orders placed before this had a plain yes/no, which is one box.
ALTER TABLE "orders" ADD COLUMN "giftBoxCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "giftNotes" JSONB;

UPDATE "orders" SET "giftBoxCount" = 1 WHERE "giftBox" = true;
