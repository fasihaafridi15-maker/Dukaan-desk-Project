# DukaanDesk — Phase 1 (plain HTML, CSS and JavaScript)

Smart Store & Business Management Platform for Pakistan's small shops. Frontend only: demo data + localStorage. No build step, no dependencies.

## How to run
**Option A (easiest, VS Code):** open this folder in VS Code → install the "Live Server" extension → right-click `index.html` → *Open with Live Server*.
**Option B (Python):** in this folder run `python -m http.server 5500` then open http://localhost:5500
**Option C:** double-click `index.html` (works in most browsers; a local server is more reliable).
Internet is only needed for the Google Fonts; the site falls back to system fonts offline.

## Pages
| File | What it is |
|---|---|
| `index.html` | Intro (gradient ASCII + fuse button, once per session) and public landing page |
| `login.html`, `register.html` | Split-screen authentication (prototype, browser-only) |
| `store.html` | Customer storefront: home, categories, search, product page, cart, COD checkout, confirmation |
| `admin.html` | Shop-owner workspace: Dashboard, Products, Inventory, Orders, Sales, Expenses, Customers, Suppliers, Reports, DeskAI, Settings |

**Demo sign in:** `imran@alnoorcollection.pk` / `demo1234` (the "Fill demo account" button does it). Registered accounts live only in your browser; passwords are not stored.

## Code layout
```
css/style.css            design system, all pages, dark mode
js/catalog.js            real-photo product catalog (62 products)
js/common.js             demo data, state + localStorage (load/save), selectors, cart, session, toast/modal/form helpers, image helper
js/effects.js            gradient ASCII, fuse button, rubber segment, flip cards, circular carousel
js/charts.js             dependency-free SVG bar charts
js/landing.js  js/auth.js  js/store.js
js/deskai/engine.js      DeskAI simulation + deskaiAsk() (the one function to swap for a backend)
js/admin/core.js         admin shell, hash router, shared helpers
js/admin/forms.js        reusable dialogs; one file per module: dashboard, products, inventory, orders, sales, expenses, customers, suppliers, reports, deskai, settings
```
## Phase 2 notes
- `load()`/`save()` in `common.js` are the only persistence boundary: replace with `fetch` calls to Express + MySQL.
- `deskaiAsk()` in `js/deskai/engine.js` returns `{text, figures, items, alert, tip, next}`; a backend AI endpoint can return the same shape. Never put API keys in frontend code.
- Auth in `common.js`/`auth.js` is a stand-in with no security.

## Photos
Every product image is a real photograph from the supplied `pictures.zip` (62 products, copied byte-for-byte into `images/products/<category>/<id>.jpg`). Nothing is generated or illustrated. `images/MANIFEST.md` maps each product to its original file and lists the 3 images that were not used and why.
Product data lives in `js/catalog.js`. To add a product photo, put the file under `images/products/<category>/` and set its path in the product (or use the Image URL field in Admin → Products). A product without a photo shows a plain "Photo not provided" box, never a generated image.

## Reset
Settings → Reset demo data, or clear this site's localStorage.
