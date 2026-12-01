-- For a database created before product archiving existed. schema.sql already contains this column
-- (and drops and recreates every table), so run this file only against an existing database you want to keep.
-- Safe to run twice.
IF COL_LENGTH('dbo.Products', 'IsArchived') IS NULL
    ALTER TABLE dbo.Products ADD IsArchived BIT NOT NULL CONSTRAINT DF_Products_IsArchived DEFAULT 0;
GO
