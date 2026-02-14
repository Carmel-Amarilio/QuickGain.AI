-- AlterTable: Change quantity columns from INT to DOUBLE PRECISION (Float)

-- Orders table
ALTER TABLE "orders" ALTER COLUMN "quantity" TYPE DOUBLE PRECISION;
ALTER TABLE "orders" ALTER COLUMN "filledQty" TYPE DOUBLE PRECISION;

-- Fills table
ALTER TABLE "fills" ALTER COLUMN "quantity" TYPE DOUBLE PRECISION;

-- Positions table
ALTER TABLE "positions" ALTER COLUMN "quantity" TYPE DOUBLE PRECISION;

-- Trades table
ALTER TABLE "trades" ALTER COLUMN "quantity" TYPE DOUBLE PRECISION;
