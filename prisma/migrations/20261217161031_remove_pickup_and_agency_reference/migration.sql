/*
  Warnings:

  - You are about to drop the column `agency_reference` on the `booking` table. All the data in the column will be lost.
  - You are about to drop the column `pickup_info` on the `booking` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "booking" DROP COLUMN "agency_reference",
DROP COLUMN "pickup_info";
