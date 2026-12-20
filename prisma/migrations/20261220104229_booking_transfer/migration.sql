-- AlterTable
ALTER TABLE "booking" ADD COLUMN     "has_transfer" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pickup_place" TEXT;
