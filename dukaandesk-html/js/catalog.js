/* Product catalog built from the real product photographs supplied by the shop owner. One product per photo. Images live in images/products/<category>/<id>.jpg.
   Phase 2: this list moves to the MySQL products table; keep the same fields. */
const CATALOG = [
 {
  "id": "cl1",
  "name": "Embroidered Maroon 3-Piece Suit",
  "sku": "CLT-001",
  "category": "Clothing",
  "price": 7490,
  "cost": 5100,
  "stock": 14,
  "reorderAt": 5,
  "status": "Active",
  "image": "images/products/clothing/cl1.jpg",
  "images": [
   "images/products/clothing/cl1.jpg"
  ],
  "description": "Maroon shirt with floral embroidery and a cutwork border, matching trousers and a cream dupatta."
 },
 {
  "id": "cl2",
  "name": "Teal Printed 3-Piece Suit with Embroidered Neckline",
  "sku": "CLT-002",
  "category": "Clothing",
  "price": 6990,
  "cost": 4700,
  "stock": 11,
  "reorderAt": 5,
  "status": "Active",
  "image": "images/products/clothing/cl2.jpg",
  "images": [
   "images/products/clothing/cl2.jpg"
  ],
  "description": "Teal and navy printed shirt with an embroidered neckline and fringed hem, with matching trousers."
 },
 {
  "id": "cl3",
  "name": "Printed Winter Suit with Shawl Dupatta, Charcoal",
  "sku": "CLT-003",
  "category": "Clothing",
  "price": 8950,
  "cost": 6200,
  "stock": 7,
  "reorderAt": 4,
  "status": "Active",
  "image": "images/products/clothing/cl3.jpg",
  "images": [
   "images/products/clothing/cl3.jpg"
  ],
  "description": "Charcoal and cream printed suit with an embroidered neckline and a heavy printed shawl dupatta."
 },
 {
  "id": "cl4",
  "name": "Brown Embroidered Kurta, Palazzo and Dupatta Set",
  "sku": "CLT-004",
  "category": "Clothing",
  "price": 9990,
  "cost": 6900,
  "stock": 6,
  "reorderAt": 4,
  "status": "Active",
  "image": "images/products/clothing/cl4.jpg",
  "images": [
   "images/products/clothing/cl4.jpg"
  ],
  "description": "Chocolate brown set with gold embroidery on the neckline and palazzo hem, finished with an organza dupatta."
 },
 {
  "id": "cl5",
  "name": "Maroon Kurta with Cream Embroidered Sharara",
  "sku": "CLT-005",
  "category": "Clothing",
  "price": 8490,
  "cost": 5800,
  "stock": 9,
  "reorderAt": 4,
  "status": "Active",
  "image": "images/products/clothing/cl5.jpg",
  "images": [
   "images/products/clothing/cl5.jpg"
  ],
  "description": "Maroon embroidered kurta with a cream sharara and a maroon organza dupatta."
 },
 {
  "id": "cl6",
  "name": "Beige Short Kurta with Shalwar and Maroon Dupatta",
  "sku": "CLT-006",
  "category": "Clothing",
  "price": 5990,
  "cost": 3900,
  "stock": 16,
  "reorderAt": 6,
  "status": "Active",
  "image": "images/products/clothing/cl6.jpg",
  "images": [
   "images/products/clothing/cl6.jpg"
  ],
  "description": "Beige short kurta with maroon neckline embroidery, matching shalwar and a maroon dupatta."
 },
 {
  "id": "cl7",
  "name": "Plum Kurta with Floral Embroidered Shawl",
  "sku": "CLT-007",
  "category": "Clothing",
  "price": 11500,
  "cost": 8000,
  "stock": 3,
  "reorderAt": 4,
  "status": "Active",
  "image": "images/products/clothing/cl7.jpg",
  "images": [
   "images/products/clothing/cl7.jpg"
  ],
  "description": "Plum kurta with a floral embroidered shawl and embroidered trouser hem."
 },
 {
  "id": "cl8",
  "name": "Mint Green Printed 3-Piece Suit",
  "sku": "CLT-008",
  "category": "Clothing",
  "price": 6490,
  "cost": 4300,
  "stock": 12,
  "reorderAt": 5,
  "status": "Active",
  "image": "images/products/clothing/cl8.jpg",
  "images": [
   "images/products/clothing/cl8.jpg"
  ],
  "description": "Mint green block-print shirt with a matching printed dupatta and trousers."
 },
 {
  "id": "cl9",
  "name": "Olive Green Kurta with Embroidered Dupatta",
  "sku": "CLT-009",
  "category": "Clothing",
  "price": 7290,
  "cost": 4900,
  "stock": 2,
  "reorderAt": 4,
  "status": "Active",
  "image": "images/products/clothing/cl9.jpg",
  "images": [
   "images/products/clothing/cl9.jpg"
  ],
  "description": "Olive green kurta with matching trousers and an embroidered organza dupatta."
 },
 {
  "id": "cl10",
  "name": "Pink Floral Printed 3-Piece Suit",
  "sku": "CLT-010",
  "category": "Clothing",
  "price": 6790,
  "cost": 4500,
  "stock": 18,
  "reorderAt": 6,
  "status": "Active",
  "image": "images/products/clothing/cl10.jpg",
  "images": [
   "images/products/clothing/cl10.jpg"
  ],
  "description": "Soft pink floral print shirt with lace trim, printed dupatta and trousers."
 },
 {
  "id": "cl11",
  "name": "Cream and Blue Floral Suit with Lace Sleeves",
  "sku": "CLT-011",
  "category": "Clothing",
  "price": 7190,
  "cost": 4800,
  "stock": 8,
  "reorderAt": 4,
  "status": "Active",
  "image": "images/products/clothing/cl11.jpg",
  "images": [
   "images/products/clothing/cl11.jpg"
  ],
  "description": "Cream and blue floral shirt with lace-trimmed sleeves, printed dupatta and cream palazzo."
 },
 {
  "id": "ft1",
  "name": "Black Embellished Toe-Ring Flat Sandals",
  "sku": "FTW-001",
  "category": "Footwear",
  "price": 2450,
  "cost": 1600,
  "stock": 15,
  "reorderAt": 6,
  "status": "Active",
  "image": "images/products/footwear/ft1.jpg",
  "images": [
   "images/products/footwear/ft1.jpg"
  ],
  "description": "Black flat sandals with braided pearl straps and a toe ring."
 },
 {
  "id": "ft2",
  "name": "Pink Floral Strap Flat Sandals",
  "sku": "FTW-002",
  "category": "Footwear",
  "price": 2250,
  "cost": 1450,
  "stock": 10,
  "reorderAt": 5,
  "status": "Active",
  "image": "images/products/footwear/ft2.jpg",
  "images": [
   "images/products/footwear/ft2.jpg"
  ],
  "description": "Blush pink flat sandals with floral embellished straps."
 },
 {
  "id": "ft3",
  "name": "Black Velvet Khussa with Silver Detail",
  "sku": "FTW-003",
  "category": "Footwear",
  "price": 3250,
  "cost": 2100,
  "stock": 8,
  "reorderAt": 5,
  "status": "Active",
  "image": "images/products/footwear/ft3.jpg",
  "images": [
   "images/products/footwear/ft3.jpg"
  ],
  "description": "Black velvet khussa with silver stone embellishment and a cushioned leather lining."
 },
 {
  "id": "ft4",
  "name": "Pink Pearl and Mirror Work Jutti",
  "sku": "FTW-004",
  "category": "Footwear",
  "price": 3450,
  "cost": 2250,
  "stock": 5,
  "reorderAt": 5,
  "status": "Active",
  "image": "images/products/footwear/ft4.jpg",
  "images": [
   "images/products/footwear/ft4.jpg"
  ],
  "description": "Pink jutti with pearl and mirror work, made for wedding events."
 },
 {
  "id": "ft5",
  "name": "Cream Embellished Kolhapuri Flats",
  "sku": "FTW-005",
  "category": "Footwear",
  "price": 2950,
  "cost": 1900,
  "stock": 12,
  "reorderAt": 5,
  "status": "Active",
  "image": "images/products/footwear/ft5.jpg",
  "images": [
   "images/products/footwear/ft5.jpg"
  ],
  "description": "Cream toe-ring flats with an embellished band across the front."
 },
 {
  "id": "ft6",
  "name": "Tan Embroidered Mule Khussa",
  "sku": "FTW-006",
  "category": "Footwear",
  "price": 2850,
  "cost": 1850,
  "stock": 9,
  "reorderAt": 5,
  "status": "Active",
  "image": "images/products/footwear/ft6.jpg",
  "images": [
   "images/products/footwear/ft6.jpg"
  ],
  "description": "Tan suede-look mule khussa with beaded embroidery."
 },
 {
  "id": "ft7",
  "name": "Cream Block-Heel Mules with Gold Accent",
  "sku": "FTW-007",
  "category": "Footwear",
  "price": 4250,
  "cost": 2900,
  "stock": 6,
  "reorderAt": 4,
  "status": "Active",
  "image": "images/products/footwear/ft7.jpg",
  "images": [
   "images/products/footwear/ft7.jpg"
  ],
  "description": "Cream block-heel mules with a gold metal accent across the strap."
 },
 {
  "id": "ft8",
  "name": "Cream Pearl-Strap Block Heels with Bow",
  "sku": "FTW-008",
  "category": "Footwear",
  "price": 4750,
  "cost": 3200,
  "stock": 2,
  "reorderAt": 4,
  "status": "Active",
  "image": "images/products/footwear/ft8.jpg",
  "images": [
   "images/products/footwear/ft8.jpg"
  ],
  "description": "Cream slingback block heels with a pearl strap and brown bow."
 },
 {
  "id": "bg1",
  "name": "Beige Floral Shoulder Bag with Beaded Handle",
  "sku": "BAG-001",
  "category": "Bags",
  "price": 2950,
  "cost": 1850,
  "stock": 10,
  "reorderAt": 4,
  "status": "Active",
  "image": "images/products/bags/bg1.jpg",
  "images": [
   "images/products/bags/bg1.jpg"
  ],
  "description": "Soft floral shoulder bag with a wooden bead handle and tassel charm."
 },
 {
  "id": "bg2",
  "name": "Patchwork Embroidered Shoulder Tote",
  "sku": "BAG-002",
  "category": "Bags",
  "price": 3850,
  "cost": 2500,
  "stock": 5,
  "reorderAt": 4,
  "status": "Active",
  "image": "images/products/bags/bg2.jpg",
  "images": [
   "images/products/bags/bg2.jpg"
  ],
  "description": "Patchwork shoulder tote with embroidered motifs and beaded tassels."
 },
 {
  "id": "bg3",
  "name": "Mirror Work Patchwork Handbag with Tassels",
  "sku": "BAG-003",
  "category": "Bags",
  "price": 4250,
  "cost": 2800,
  "stock": 7,
  "reorderAt": 4,
  "status": "Active",
  "image": "images/products/bags/bg3.jpg",
  "images": [
   "images/products/bags/bg3.jpg"
  ],
  "description": "Colourful patchwork handbag with mirror work, a pink handle and tassel charms."
 },
 {
  "id": "bg4",
  "name": "Floral Tapestry Pleated Shoulder Bag",
  "sku": "BAG-004",
  "category": "Bags",
  "price": 3450,
  "cost": 2200,
  "stock": 9,
  "reorderAt": 4,
  "status": "Active",
  "image": "images/products/bags/bg4.jpg",
  "images": [
   "images/products/bags/bg4.jpg"
  ],
  "description": "Pleated shoulder bag in floral tapestry fabric with a matching handle."
 },
 {
  "id": "bg5",
  "name": "Embroidered Floral Canvas Tote",
  "sku": "BAG-005",
  "category": "Bags",
  "price": 3650,
  "cost": 2350,
  "stock": 3,
  "reorderAt": 4,
  "status": "Active",
  "image": "images/products/bags/bg5.jpg",
  "images": [
   "images/products/bags/bg5.jpg"
  ],
  "description": "Cream canvas tote with floral embroidery and brown handles."
 },
 {
  "id": "bg6",
  "name": "Cream Canvas Tote with Bow Charm",
  "sku": "BAG-006",
  "category": "Bags",
  "price": 2950,
  "cost": 1850,
  "stock": 14,
  "reorderAt": 5,
  "status": "Active",
  "image": "images/products/bags/bg6.jpg",
  "images": [
   "images/products/bags/bg6.jpg"
  ],
  "description": "Cream canvas tote with side pockets, embroidered detail and a bow charm."
 },
 {
  "id": "cs1",
  "name": "J'adore Eau de Parfum",
  "sku": "COS-001",
  "category": "Cosmetics",
  "price": 14500,
  "cost": 10800,
  "stock": 4,
  "reorderAt": 3,
  "status": "Active",
  "image": "images/products/cosmetics/cs1.jpg",
  "images": [
   "images/products/cosmetics/cs1.jpg"
  ],
  "description": "Women's eau de parfum in a gold-collared glass bottle with its box."
 },
 {
  "id": "cs2",
  "name": "MARS Candylicious Lip Gloss, Cherry Cola",
  "sku": "COS-002",
  "category": "Cosmetics",
  "price": 850,
  "cost": 520,
  "stock": 30,
  "reorderAt": 10,
  "status": "Active",
  "image": "images/products/cosmetics/cs2.jpg",
  "images": [
   "images/products/cosmetics/cs2.jpg"
  ],
  "description": "4ml lip gloss in Cherry Cola with a doe-foot applicator."
 },
 {
  "id": "cs3",
  "name": "MARS Lip Liner and Lip Gloss Set, Cherry Cola",
  "sku": "COS-003",
  "category": "Cosmetics",
  "price": 1350,
  "cost": 850,
  "stock": 18,
  "reorderAt": 8,
  "status": "Active",
  "image": "images/products/cosmetics/cs3.jpg",
  "images": [
   "images/products/cosmetics/cs3.jpg"
  ],
  "description": "Edge of Desire lip liner paired with Cherry Cola lip gloss."
 },
 {
  "id": "cs4",
  "name": "rhode Peptide Lip Tint with Waterproof Lip Liner",
  "sku": "COS-004",
  "category": "Cosmetics",
  "price": 4800,
  "cost": 3500,
  "stock": 6,
  "reorderAt": 4,
  "status": "Active",
  "image": "images/products/cosmetics/cs4.jpg",
  "images": [
   "images/products/cosmetics/cs4.jpg"
  ],
  "description": "Peptide lip tint tube with a waterproof lip liner pencil."
 },
 {
  "id": "cs5",
  "name": "Eyeshadow Palette with Applicator Brush",
  "sku": "COS-005",
  "category": "Cosmetics",
  "price": 1950,
  "cost": 1200,
  "stock": 13,
  "reorderAt": 6,
  "status": "Active",
  "image": "images/products/cosmetics/cs5.jpg",
  "images": [
   "images/products/cosmetics/cs5.jpg"
  ],
  "description": "Warm-toned eyeshadow palette with matte, shimmer and glitter shades and a double-ended brush."
 },
 {
  "id": "cs6",
  "name": "Matte Lip Colour Set, Nude and Rose Shades",
  "sku": "COS-006",
  "category": "Cosmetics",
  "price": 1250,
  "cost": 750,
  "stock": 20,
  "reorderAt": 8,
  "status": "Active",
  "image": "images/products/cosmetics/cs6.jpg",
  "images": [
   "images/products/cosmetics/cs6.jpg"
  ],
  "description": "Set of matte lip colour sticks in nude, peach and rose shades."
 },
 {
  "id": "cs7",
  "name": "GLOWMARY Matte Lip Tint Set of 4",
  "sku": "COS-007",
  "category": "Cosmetics",
  "price": 1450,
  "cost": 900,
  "stock": 4,
  "reorderAt": 8,
  "status": "Active",
  "image": "images/products/cosmetics/cs7.jpg",
  "images": [
   "images/products/cosmetics/cs7.jpg"
  ],
  "description": "Four matte lip tints in nude and berry shades."
 },
 {
  "id": "cs8",
  "name": "Vaseline Cocoa Radiant Body Lotion 400ml with Cocoa Glow Tin",
  "sku": "COS-008",
  "category": "Cosmetics",
  "price": 1150,
  "cost": 800,
  "stock": 22,
  "reorderAt": 10,
  "status": "Active",
  "image": "images/products/cosmetics/cs8.jpg",
  "images": [
   "images/products/cosmetics/cs8.jpg"
  ],
  "description": "Intensive care cocoa butter body lotion with a matching Cocoa Glow tin."
 },
 {
  "id": "cs9",
  "name": "NIVEA Soft Moisturising Cream",
  "sku": "COS-009",
  "category": "Cosmetics",
  "price": 750,
  "cost": 520,
  "stock": 35,
  "reorderAt": 12,
  "status": "Active",
  "image": "images/products/cosmetics/cs9.jpg",
  "images": [
   "images/products/cosmetics/cs9.jpg"
  ],
  "description": "Light moisturising cream for face, body and hands, shown in tube and jar sizes."
 },
 {
  "id": "cs10",
  "name": "Vaseline Lip Therapy, Rosy Lips",
  "sku": "COS-010",
  "category": "Cosmetics",
  "price": 450,
  "cost": 290,
  "stock": 40,
  "reorderAt": 15,
  "status": "Active",
  "image": "images/products/cosmetics/cs10.jpg",
  "images": [
   "images/products/cosmetics/cs10.jpg"
  ],
  "description": "Rosy Lips lip balm stick and 20g tin."
 },
 {
  "id": "cs11",
  "name": "rhode Peptide Lip Tint, Set of 4 Shades",
  "sku": "COS-011",
  "category": "Cosmetics",
  "price": 4200,
  "cost": 3000,
  "stock": 5,
  "reorderAt": 4,
  "status": "Active",
  "image": "images/products/cosmetics/cs11.jpg",
  "images": [
   "images/products/cosmetics/cs11.jpg"
  ],
  "description": "Four peptide lip tint tubes in nude, pink, berry and chocolate shades."
 },
 {
  "id": "cs12",
  "name": "Tortoiseshell Cat-Eye Glasses",
  "sku": "COS-012",
  "category": "Cosmetics",
  "price": 1850,
  "cost": 1100,
  "stock": 11,
  "reorderAt": 5,
  "status": "Active",
  "image": "images/products/cosmetics/cs12.jpg",
  "images": [
   "images/products/cosmetics/cs12.jpg"
  ],
  "description": "Tortoiseshell cat-eye glasses frame with clear lenses."
 },
 {
  "id": "cs13",
  "name": "Black Round Frame Glasses",
  "sku": "COS-013",
  "category": "Cosmetics",
  "price": 1450,
  "cost": 850,
  "stock": 14,
  "reorderAt": 5,
  "status": "Active",
  "image": "images/products/cosmetics/cs13.jpg",
  "images": [
   "images/products/cosmetics/cs13.jpg"
  ],
  "description": "Black round-frame glasses with clear lenses."
 },
 {
  "id": "cs14",
  "name": "Black Rectangular Sunglasses",
  "sku": "COS-014",
  "category": "Cosmetics",
  "price": 1650,
  "cost": 950,
  "stock": 16,
  "reorderAt": 5,
  "status": "Active",
  "image": "images/products/cosmetics/cs14.jpg",
  "images": [
   "images/products/cosmetics/cs14.jpg"
  ],
  "description": "Black rectangular sunglasses with dark lenses and a textured arm."
 },
 {
  "id": "ac1",
  "name": "Sun and Moon Crystal Open Cuff Bracelet",
  "sku": "ACC-001",
  "category": "Accessories",
  "price": 1650,
  "cost": 950,
  "stock": 19,
  "reorderAt": 8,
  "status": "Active",
  "image": "images/products/accessories/ac1.jpg",
  "images": [
   "images/products/accessories/ac1.jpg"
  ],
  "description": "Gold-tone open cuff bracelet with a crystal sun and moon."
 },
 {
  "id": "ac2",
  "name": "Gold Flower and Pearl Cuff Bracelet",
  "sku": "ACC-002",
  "category": "Accessories",
  "price": 2450,
  "cost": 1500,
  "stock": 6,
  "reorderAt": 5,
  "status": "Active",
  "image": "images/products/accessories/ac2.jpg",
  "images": [
   "images/products/accessories/ac2.jpg"
  ],
  "description": "Gold-tone cuff bracelet with a textured flower and a baroque pearl."
 },
 {
  "id": "ac3",
  "name": "Chunky Marble and Gold Bangle Set",
  "sku": "ACC-003",
  "category": "Accessories",
  "price": 2950,
  "cost": 1800,
  "stock": 9,
  "reorderAt": 4,
  "status": "Active",
  "image": "images/products/accessories/ac3.jpg",
  "images": [
   "images/products/accessories/ac3.jpg"
  ],
  "description": "Stack of chunky gold and marbled resin bangles."
 },
 {
  "id": "ac4",
  "name": "Gold Sun Pendant Necklace",
  "sku": "ACC-004",
  "category": "Accessories",
  "price": 1450,
  "cost": 850,
  "stock": 2,
  "reorderAt": 5,
  "status": "Active",
  "image": "images/products/accessories/ac4.jpg",
  "images": [
   "images/products/accessories/ac4.jpg"
  ],
  "description": "Fine gold-tone chain with a sun-shaped pendant."
 },
 {
  "id": "ac5",
  "name": "Gold Crystal Bangle Bracelet Set",
  "sku": "ACC-005",
  "category": "Accessories",
  "price": 3250,
  "cost": 2000,
  "stock": 7,
  "reorderAt": 4,
  "status": "Active",
  "image": "images/products/accessories/ac5.jpg",
  "images": [
   "images/products/accessories/ac5.jpg"
  ],
  "description": "Set of slim gold-tone bangle bracelets with crystal detail."
 },
 {
  "id": "el1",
  "name": "Ultra19 Smart Watch Set with Earbuds and 8 Straps",
  "sku": "ELC-001",
  "category": "Electronics",
  "price": 4990,
  "cost": 3500,
  "stock": 12,
  "reorderAt": 5,
  "status": "Active",
  "image": "images/products/electronics/el1.jpg",
  "images": [
   "images/products/electronics/el1.jpg"
  ],
  "description": "Smart watch gift set with earbuds, charging cable and eight interchangeable straps."
 },
 {
  "id": "el2",
  "name": "Pink 20W Power Bank with Built-in Cables",
  "sku": "ELC-002",
  "category": "Electronics",
  "price": 3450,
  "cost": 2400,
  "stock": 0,
  "reorderAt": 4,
  "status": "Active",
  "image": "images/products/electronics/el2.jpg",
  "images": [
   "images/products/electronics/el2.jpg"
  ],
  "description": "Pink 20W power bank with a battery percentage display and built-in charging cables."
 },
 {
  "id": "el3",
  "name": "Clip-on LED Fill Light for Phone",
  "sku": "ELC-003",
  "category": "Electronics",
  "price": 1450,
  "cost": 850,
  "stock": 17,
  "reorderAt": 6,
  "status": "Active",
  "image": "images/products/electronics/el3.jpg",
  "images": [
   "images/products/electronics/el3.jpg"
  ],
  "description": "Clip-on LED light for phone video calls and photos, with a tripod-style mount."
 },
 {
  "id": "el4",
  "name": "Instax Mini 12 Instant Camera, Pastel Blue",
  "sku": "ELC-004",
  "category": "Electronics",
  "price": 21500,
  "cost": 17500,
  "stock": 4,
  "reorderAt": 3,
  "status": "Active",
  "image": "images/products/electronics/el4.jpg",
  "images": [
   "images/products/electronics/el4.jpg"
  ],
  "description": "Instant film camera in pastel blue with a wrist strap."
 },
 {
  "id": "el5",
  "name": "AirPods with Charging Case",
  "sku": "ELC-005",
  "category": "Electronics",
  "price": 4499,
  "cost": 3200,
  "stock": 10,
  "reorderAt": 5,
  "status": "Active",
  "image": "images/products/electronics/el5.jpg",
  "images": [
   "images/products/electronics/el5.jpg"
  ],
  "description": "Wireless earbuds with a charging case, shown with its box."
 },
 {
  "id": "el6",
  "name": "Vintage Compact Digital Cameras, Assorted",
  "sku": "ELC-006",
  "category": "Electronics",
  "price": 13500,
  "cost": 9500,
  "stock": 3,
  "reorderAt": 3,
  "status": "Active",
  "image": "images/products/electronics/el6.jpg",
  "images": [
   "images/products/electronics/el6.jpg"
  ],
  "description": "Compact point-and-shoot digital cameras from Sony, Olympus and Nikon."
 },
 {
  "id": "el7",
  "name": "Over-Ear Wireless Headphones, Silver",
  "sku": "ELC-007",
  "category": "Electronics",
  "price": 11500,
  "cost": 8500,
  "stock": 5,
  "reorderAt": 3,
  "status": "Active",
  "image": "images/products/electronics/el7.jpg",
  "images": [
   "images/products/electronics/el7.jpg"
  ],
  "description": "Silver over-ear wireless headphones, shown with the box."
 },
 {
  "id": "gr1",
  "name": "Samyang Buldak Carbonara Hot Chicken Ramen",
  "sku": "GRC-001",
  "category": "Grocery",
  "price": 450,
  "cost": 330,
  "stock": 60,
  "reorderAt": 20,
  "status": "Active",
  "image": "images/products/grocery/gr1.jpg",
  "images": [
   "images/products/grocery/gr1.jpg"
  ],
  "description": "Korean hot chicken flavour instant ramen, carbonara variety."
 },
 {
  "id": "gr2",
  "name": "Al Shifa Natural Honey 250g",
  "sku": "GRC-002",
  "category": "Grocery",
  "price": 1350,
  "cost": 980,
  "stock": 14,
  "reorderAt": 8,
  "status": "Active",
  "image": "images/products/grocery/gr2.jpg",
  "images": [
   "images/products/grocery/gr2.jpg"
  ],
  "description": "100% natural honey in a 250g glass jar."
 },
 {
  "id": "gr3",
  "name": "Lipton Green Tea, 20 Tea Bags",
  "sku": "GRC-003",
  "category": "Grocery",
  "price": 520,
  "cost": 390,
  "stock": 26,
  "reorderAt": 10,
  "status": "Active",
  "image": "images/products/grocery/gr3.jpg",
  "images": [
   "images/products/grocery/gr3.jpg"
  ],
  "description": "100% natural green tea, box of 20 tea bags."
 },
 {
  "id": "gr4",
  "name": "Tapal Danedar Black Tea 900g",
  "sku": "GRC-004",
  "category": "Grocery",
  "price": 1650,
  "cost": 1380,
  "stock": 9,
  "reorderAt": 12,
  "status": "Active",
  "image": "images/products/grocery/gr4.jpg",
  "images": [
   "images/products/grocery/gr4.jpg"
  ],
  "description": "Strong, aromatic black tea in a 900g pouch."
 },
 {
  "id": "gr5",
  "name": "Nescafé Selection Instant Coffee 100g",
  "sku": "GRC-005",
  "category": "Grocery",
  "price": 1350,
  "cost": 1050,
  "stock": 15,
  "reorderAt": 8,
  "status": "Active",
  "image": "images/products/grocery/gr5.jpg",
  "images": [
   "images/products/grocery/gr5.jpg"
  ],
  "description": "Instant coffee in a 100g glass jar."
 },
 {
  "id": "gr6",
  "name": "Prepto Cocoa Powder Jar",
  "sku": "GRC-006",
  "category": "Grocery",
  "price": 950,
  "cost": 680,
  "stock": 11,
  "reorderAt": 6,
  "status": "Active",
  "image": "images/products/grocery/gr6.jpg",
  "images": [
   "images/products/grocery/gr6.jpg"
  ],
  "description": "Cocoa powder in a resealable jar, for baking and drinks."
 },
 {
  "id": "gr7",
  "name": "Hershey's Chocolate Syrup",
  "sku": "GRC-007",
  "category": "Grocery",
  "price": 780,
  "cost": 580,
  "stock": 18,
  "reorderAt": 8,
  "status": "Active",
  "image": "images/products/grocery/gr7.jpg",
  "images": [
   "images/products/grocery/gr7.jpg"
  ],
  "description": "Genuine chocolate flavour syrup in a squeeze bottle."
 },
 {
  "id": "gr8",
  "name": "Tropical Sun Golden Sella Basmati Rice",
  "sku": "GRC-008",
  "category": "Grocery",
  "price": 2450,
  "cost": 2000,
  "stock": 21,
  "reorderAt": 10,
  "status": "Active",
  "image": "images/products/grocery/gr8.jpg",
  "images": [
   "images/products/grocery/gr8.jpg"
  ],
  "description": "Pure golden sella basmati rice in a resealable carry bag."
 },
 {
  "id": "gr9",
  "name": "Nutella Hazelnut Spread 750g",
  "sku": "GRC-009",
  "category": "Grocery",
  "price": 2150,
  "cost": 1750,
  "stock": 13,
  "reorderAt": 8,
  "status": "Active",
  "image": "images/products/grocery/gr9.jpg",
  "images": [
   "images/products/grocery/gr9.jpg"
  ],
  "description": "Hazelnut cocoa spread in a 750g jar."
 },
 {
  "id": "gr10",
  "name": "Pringles Chips, Assorted Flavours (3 cans)",
  "sku": "GRC-010",
  "category": "Grocery",
  "price": 1450,
  "cost": 1100,
  "stock": 24,
  "reorderAt": 10,
  "status": "Active",
  "image": "images/products/grocery/gr10.jpg",
  "images": [
   "images/products/grocery/gr10.jpg"
  ],
  "description": "Three cans of Pringles: Original, Paprika and Sour Cream and Onion."
 },
 {
  "id": "gr11",
  "name": "Snickers Minis Pouch",
  "sku": "GRC-011",
  "category": "Grocery",
  "price": 650,
  "cost": 480,
  "stock": 32,
  "reorderAt": 12,
  "status": "Active",
  "image": "images/products/grocery/gr11.jpg",
  "images": [
   "images/products/grocery/gr11.jpg"
  ],
  "description": "Pouch of Snickers minis, peanut and caramel chocolate bars."
 }
];
const CATEGORY_COVER = {Clothing:'cl3',Footwear:'ft4',Bags:'bg3',Cosmetics:'cs1',Accessories:'ac3',Electronics:'el1',Grocery:'gr9'};
