-- DukaanDesk Phase 2A | 007: data every installation needs (NOT demo data)
USE dukaandesk;

INSERT INTO categories (name, slug, sort_order) VALUES
 ('Clothing','clothing',1),('Footwear','footwear',2),('Bags','bags',3),('Cosmetics','cosmetics',4),
 ('Accessories','accessories',5),('Electronics','electronics',6),('Grocery','grocery',7);

INSERT INTO expense_categories (name) VALUES
 ('Rent'),('Electricity'),('Stock purchase'),('Salary'),('Packaging'),('Transport'),('Other');

-- Counters continue from the Phase 1 demo numbering (orders DD-1043, sales S-311, POs PO-105).
INSERT INTO sequences (name, next_value) VALUES ('order',1043),('sale',311),('purchase',105);

INSERT INTO schema_migrations (version) VALUES ('007_reference_data');
