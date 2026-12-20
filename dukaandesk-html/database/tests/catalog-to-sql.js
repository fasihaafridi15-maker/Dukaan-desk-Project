// Turns the Phase 1 catalogue (js/catalog.js) into SQL for a TEST database. Prints SQL only; touches no database.
// Used by catalog-compat.sh. Product names/prices/costs/image paths are copied exactly, nothing is retyped.
const fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const C = (new Function('window', fs.readFileSync(path.join(root, 'js', 'catalog.js'), 'utf8') + ';return CATALOG;'))({});
const q = s => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "''") + "'";
const out = [];
for (const p of C) {
  out.push(`INSERT INTO products (sku,name,category_id,description,price,cost,status) VALUES (${q(p.sku)},${q(p.name)},(SELECT id FROM categories WHERE name=${q(p.category)}),${q(p.description || '')},${p.price},${p.cost},${q(p.status.toLowerCase())});`);
  const imgs = (p.images && p.images.length ? p.images : [p.image]).filter(Boolean);
  imgs.forEach((im, i) => out.push(`INSERT INTO product_images (product_id,path,sort_order) SELECT id,${q(im)},${i} FROM products WHERE sku=${q(p.sku)};`));
  if (p.stock > 0) out.push(`CALL sp_set_stock((SELECT id FROM products WHERE sku=${q(p.sku)}),${p.stock},'Opening stock',NULL);`);
  out.push(`UPDATE inventory SET reorder_level=${p.reorderAt} WHERE product_id=(SELECT id FROM products WHERE sku=${q(p.sku)});`);
}
console.log(out.join('\n'));
console.error(JSON.stringify({ products: C.length, stock: C.reduce((a, p) => a + p.stock, 0), images: C.map(p => (p.images && p.images.length ? p.images : [p.image])).flat().filter(Boolean) }));
