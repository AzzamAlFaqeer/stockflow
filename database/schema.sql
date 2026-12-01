-- StockFlow schema for Microsoft SQL Server (T-SQL)
IF DB_ID('stockflow') IS NULL CREATE DATABASE stockflow;
GO
USE stockflow;
GO
IF OBJECT_ID('dbo.StockMovements') IS NOT NULL DROP TABLE dbo.StockMovements;
IF OBJECT_ID('dbo.Products') IS NOT NULL DROP TABLE dbo.Products;
IF OBJECT_ID('dbo.Users') IS NOT NULL DROP TABLE dbo.Users;
GO
-- Roles: viewer (read), manager (+ create products, adjust stock), admin (+ manage users).
CREATE TABLE dbo.Users (
    Id           INT IDENTITY(1,1) PRIMARY KEY,
    Username     NVARCHAR(40)  NOT NULL UNIQUE,
    PasswordHash NVARCHAR(200) NOT NULL,
    Role         VARCHAR(10)   NOT NULL CHECK (Role IN ('viewer','manager','admin')),
    IsActive     BIT           NOT NULL CONSTRAINT DF_Users_IsActive DEFAULT 1,
    CreatedAt    DATETIME2     NOT NULL CONSTRAINT DF_Users_CreatedAt DEFAULT SYSUTCDATETIME()
);
CREATE TABLE dbo.Products (
    Id         INT IDENTITY(1,1) PRIMARY KEY,
    Sku        NVARCHAR(40)   NOT NULL UNIQUE,
    Name       NVARCHAR(120)  NOT NULL,
    Price      DECIMAL(10,2)  NOT NULL CHECK (Price >= 0),
    Quantity   INT            NOT NULL CONSTRAINT DF_Products_Quantity DEFAULT 0 CHECK (Quantity >= 0),
    CreatedAt  DATETIME2      NOT NULL CONSTRAINT DF_Products_CreatedAt DEFAULT SYSUTCDATETIME()
);
CREATE TABLE dbo.StockMovements (
    Id         INT IDENTITY(1,1) PRIMARY KEY,
    ProductId  INT           NOT NULL REFERENCES dbo.Products(Id),
    Delta      INT           NOT NULL CHECK (Delta <> 0),
    Reason     NVARCHAR(200) NULL,
    CreatedAt  DATETIME2     NOT NULL CONSTRAINT DF_Movements_CreatedAt DEFAULT SYSUTCDATETIME()
);
CREATE INDEX IX_StockMovements_Product ON dbo.StockMovements(ProductId, CreatedAt DESC);
GO
INSERT INTO dbo.Products (Sku, Name, Price, Quantity) VALUES
 ('USB-C-1M', N'USB-C cable 1m', 19.00, 120),
 ('PWR-20K',  N'Power bank 20000mAh', 129.00, 8),
 ('MSE-WL',   N'Wireless mouse', 45.50, 3);
GO
