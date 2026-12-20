# Owner setup (Phase 2C)

There is **no default account** and **no sign-up page or API**. The one owner account is created once, on the server, by someone who has the database admin login. Nothing below needs (or should ever use) a password written in a file.

## 1. One-time setup
1. Install and migrate as in `README.md` (steps 1 to 4), so `.env` has `DB_ADMIN_USER` / `DB_ADMIN_PASSWORD`, and `npm install` has been run (it installs `bcrypt`).
2. Run:

       npm run owner:create

   It asks for the owner's **email**, **display name** and a **password** (typed twice, hidden, not echoed, not saved anywhere).
3. The password must be at least 12 characters (at most 72 bytes), mix letters with numbers or symbols, not be a common or repetitive password, and not contain your email name or your name. Weak passwords are refused with the reasons.
4. Success prints `Owner account created`. The password is stored only as a bcrypt hash (cost 12).
5. Running it again refuses (`An owner account already exists`). That is intentional.

For automation only: `DD_OWNER_PASSWORD='...' npm run owner:create -- --email owner@shop.pk --name "Shop Owner"`. Prefer the hidden prompt; environment variables can be visible to other users on the machine and in shell history.

## 2. First login
    GET  /api/auth/csrf                      -> { data: { csrfToken } }  (+ session cookie)
    POST /api/auth/login  { email, password } with header X-CSRF-Token
See `API.md` (section "How a browser talks to the owner API").

## 3. Recovery and maintenance (on the server, admin account)
| Need | Command |
|---|---|
| Forgot the password | `node scripts/owner-admin.js reset-password --email owner@shop.pk` (clears any lockout, ends every session) |
| Locked out and in a hurry | `node scripts/owner-admin.js unlock --email owner@shop.pk` (or wait 15 minutes) |
| Lock someone out of everything now | `node scripts/owner-admin.js deactivate --email owner@shop.pk` (sessions end immediately) |
| Re-enable | `node scripts/owner-admin.js activate --email owner@shop.pk` |
| Change the password while logged in | `POST /api/auth/change-password` (ends all sessions; log in again) |

Every one of these writes an audit row (`owner.setup`, `owner.password_reset_admin`, `owner.unlock_admin`, `owner.deactivate_admin`, `owner.activate_admin`). These commands use the database admin account, so run them only on the server and keep that account out of the web server's `.env` in production if you can (put it in the environment of the person running the command).
