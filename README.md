# IDX Exchange Listings

A real-estate listings app built on MLS (RETS/IDX) data. Users can search properties by city, ZIP, price, beds and baths, sort and page through results, open a detail page with a photo gallery, open houses and a map, and save favorites in the browser.

![Listings page](docs/screenshot.png)

## Tech stack

| Layer | Tool | Version |
|---|---|---|
| Runtime | Node.js | 20+ (developed on 25.9) |
| API | Express | 5.2 |
| DB driver | mysql2 (promise API) | 3.24 |
| Database | MySQL | 8+ |
| UI | React | 19.3 |
| Routing | react-router-dom | 7.18 |
| Build / dev server | Vite (with React Compiler) | 8.3 |
| Frontend tests | Vitest + Testing Library + jsdom | 4.1 / 16.3 / 29.1 |
| Backend tests | Jest + Supertest | 30.5 / 7.3 |
| Lint | ESLint (flat config) | 10.13 |

## Local setup (fresh machine)

1. **Install tools.** Node.js 20 or newer (`node -v`), Git, and MySQL 8. On macOS:
   ```bash
   brew install node mysql
   brew services start mysql
   ```
2. **Clone the repo.**
   ```bash
   git clone https://github.com/samiam621/IDX-Exchange-SDE.git
   cd IDX-Exchange-SDE
   ```
3. **Load the data.** The app reads two tables, `rets_property` and `rets_openhouse` (see [Database schema](#database-schema)). The data is not in this repo; get the SQL dump from the IDX Exchange program materials and import it:
   ```bash
   mysql -u root -p -e "CREATE DATABASE idx"
   mysql -u root -p idx < path/to/dump.sql
   ```
4. **Configure the backend.** Copy the example env file and fill in your MySQL login and the database name from step 3:
   ```bash
   cp backend/.env.example backend/.env
   ```
   | Variable | Meaning |
   |---|---|
   | `DB_HOST` | MySQL host, usually `127.0.0.1` |
   | `DB_PORT` | MySQL port, usually `3306` |
   | `DB_USER` / `DB_PASSWORD` | MySQL login |
   | `DB_NAME` | database holding `rets_property` and `rets_openhouse` |
5. **(Optional) Google Maps.** The detail page map uses the Maps Embed API. Put a key in `frontend/.env.local`:
   ```
   REACT_APP_GOOGLE_MAPS_API_KEY=your_key
   ```
   Without it everything works except the map shows a Google error.
6. **Install dependencies.**
   ```bash
   npm install --prefix backend
   npm install --prefix frontend
   ```
7. **Start the API** (port 5000), in one terminal:
   ```bash
   npm --prefix backend start
   ```
   Check it: `curl http://localhost:5000/api/health` should print `{"status":"ok","db":"connected"}`.
8. **Start the frontend** (port 3000), in a second terminal:
   ```bash
   npm --prefix frontend run dev
   ```
   Open http://localhost:3000. Vite proxies every `/api/*` request to port 5000, so the browser never makes a cross-origin call.
9. **(Optional) Add the performance indexes** from week 9:
   ```bash
   cd backend && node scripts/explain.js --create-indexes
   ```

### Tests and lint

```bash
cd backend && npm test        # Jest + Supertest, DB is mocked, prints coverage
cd backend && npm run lint
cd frontend && npm test       # Vitest, prints coverage
cd frontend && npm run lint
```

Both test commands fail if statement or line coverage drops below 70%. No database is needed for tests. `frontend/tests/week5/live.test.js` hits the real servers and skips itself when they are not running.

## Architecture

```
Browser ──> Vite dev server :3000 ──/api proxy──> Express :5000 ──> MySQL
            (React app)                           (routes/properties.js)
```

```
.
├── .github/pull_request_template.md
├── backend/
│   ├── index.js              Express app: request logger, mounts routes, listens on 5000
│   ├── config/db.js          mysql2 connection pool built from .env
│   ├── routes/health.js      GET /api/health, checks the DB answers
│   ├── routes/properties.js  list, detail and open-house endpoints, input validation
│   ├── scripts/explain.js    week 9 EXPLAIN/timing script, creates indexes
│   └── tests/                Jest + Supertest route tests (pool is mocked)
├── frontend/
│   ├── src/
│   │   ├── main.jsx          React entry point
│   │   ├── App.jsx           router, nav bar, error boundary
│   │   ├── api/client.js     fetch wrappers; turn HTTP errors into readable messages
│   │   ├── components/       PropertyCard, PropertyFilters, Pagination, carousel, gallery, map, open houses, ErrorBoundary
│   │   ├── pages/            ListingsPage, PropertyDetailPage, FavoritesPage
│   │   ├── hooks/            useFavorites: localStorage-backed favorites shared across components
│   │   └── utils/            format.js (price, time, photo parsing), pageNumbers.js (pagination with ellipsis)
│   └── tests/                Vitest tests, grouped by the week they were written
└── docs/                     week 9 performance notes
```

**Data flow on the listings page:** `PropertyFilters` hands its values to `ListingsPage`, which combines filters, sort and current page into one query key. A change to the key triggers `fetchProperties`; responses for an older key are ignored so a slow request can't overwrite newer results. The API returns `{ total, limit, offset, results }`, and `total` drives `Pagination`.

## API reference

Base URL: `http://localhost:5000/api`. All responses are JSON. Errors are `{ "error": "message" }`. Example values below are shortened and illustrative; field names and shapes are exact.

### `GET /api/health`

Checks that the API can reach MySQL.

```bash
curl http://localhost:5000/api/health
```
```json
{ "status": "ok", "db": "connected" }
```
`500` with `{ "status": "error", "db": "disconnected" }` if MySQL is down.

### `GET /api/properties`

Paged, filtered, sorted list of properties.

| Query param | Type | Default | Meaning |
|---|---|---|---|
| `city` | string | | exact city match (`L_City`) |
| `zipcode` | string | | exact ZIP match (`L_Zip`) |
| `minPrice` / `maxPrice` | number ≥ 0 | | price range, inclusive (`L_SystemPrice`) |
| `beds` | number ≥ 0 | | at least this many bedrooms (`L_Keyword2`) |
| `baths` | number ≥ 0 | | at least this many bathrooms (`LM_Dec_3`) |
| `sortBy` | `L_SystemPrice`, `L_ListingDate`, `LM_Int2_3`, `L_Keyword2` | `id` | price, date listed, sqft, beds |
| `sortOrder` | `asc` / `desc` | `asc` | |
| `limit` | integer 1–100 | 20 | page size |
| `offset` | integer ≥ 0 | 0 | rows to skip |

```bash
curl "http://localhost:5000/api/properties?city=Irvine&minPrice=500000&beds=3&sortBy=L_SystemPrice&sortOrder=asc&limit=2&offset=0"
```
```json
{
  "total": 87,
  "limit": 2,
  "offset": 0,
  "results": [
    {
      "id": 1042,
      "L_Address": "12 Example Way",
      "L_City": "Irvine",
      "L_State": "CA",
      "L_Zip": "92618",
      "L_SystemPrice": 849000,
      "L_Keyword2": 3,
      "LM_Dec_3": "2.00",
      "LM_Int2_3": 1650,
      "L_Photos": "[\"https://.../1.jpg\",\"https://.../2.jpg\"]"
    },
    { "id": 2210, "...": "..." }
  ]
}
```

Errors (`400`):
```json
{ "error": "limit must be a whole number from 1 to 100" }
{ "error": "offset must be a whole number, 0 or more" }
{ "error": "minPrice must be a number, 0 or more" }
{ "error": "minPrice cannot be greater than maxPrice" }
{ "error": "sortBy must be one of: L_SystemPrice, L_ListingDate, LM_Int2_3, L_Keyword2" }
{ "error": "sortOrder must be asc or desc" }
```
`500` `{ "error": "Server error" }` on a database failure.

### `GET /api/properties/:id`

Every column for one property. `:id` must be a positive whole number.

```bash
curl http://localhost:5000/api/properties/1042
```
```json
{
  "id": 1042,
  "L_ListingID": "OC26123456",
  "L_DisplayId": "OC26123456",
  "L_Address": "12 Example Way",
  "L_City": "Irvine",
  "L_State": "CA",
  "L_Zip": "92618",
  "L_SystemPrice": 849000,
  "L_Keyword2": 3,
  "LM_Dec_3": "2.00",
  "LM_Int2_3": 1650,
  "L_Remarks": "Bright end unit...",
  "L_Photos": "[\"https://.../1.jpg\"]",
  "LMD_MP_Latitude": 33.66,
  "LMD_MP_Longitude": -117.77,
  "...": "every other rets_property column"
}
```
| Status | Body |
|---|---|
| `400` | `{ "error": "Property ID must be a positive whole number within the supported range" }` |
| `404` | `{ "error": "Property with ID 999999 was not found" }` |
| `500` | `{ "error": "Unable to retrieve this property" }` |

### `GET /api/properties/:id/openhouses`

Open houses for one property, soonest first. Returns `[]` when there are none.

```bash
curl http://localhost:5000/api/properties/1042/openhouses
```
```json
[
  {
    "id": 77,
    "L_ListingID": "OC26123456",
    "OpenHouseDate": "2026-09-27T07:00:00.000Z",
    "OH_StartTime": "13:00:00",
    "OH_EndTime": "16:00:00",
    "all_data": "{\"OH_Date\":\"2026-09-27\",\"OH_StartTime\":\"13:00:00\",\"OpenHouseRemarks\":\"Cookies!\"}"
  }
]
```
Same `400` / `404` as the detail route; `500` is `{ "error": "Unable to retrieve open houses for this property" }`.

## Database schema

Two tables imported from the MLS feed. Column names are the RETS field names, so several are not self-explanatory; this table lists the ones the app uses.

**`rets_property`**, one row per listing

| Column | Meaning |
|---|---|
| `id` | primary key, used in URLs |
| `L_ListingID` | MLS listing id, joins to `rets_openhouse` |
| `L_DisplayId` | MLS number shown to users |
| `L_Address`, `L_City`, `L_State`, `L_Zip` | location |
| `L_SystemPrice` | list price |
| `L_Keyword2` | bedrooms |
| `LM_Dec_3` | bathrooms (decimal) |
| `LM_Int2_3` | living area, sqft |
| `L_ListingDate` | date listed |
| `L_Photos` | JSON array of photo URLs, stored as text (sometimes `''` or invalid) |
| `L_Remarks` | description |
| `LMD_MP_Latitude`, `LMD_MP_Longitude` | map coordinates |
| `L_Status`, `L_Type_`, `YearBuilt`, `Cooling`, `Heating`, `View`, `AssociationFee`, ... | shown in the detail page's "Property Details" table |

Indexes added in week 9: `idx_city_price (L_City, L_SystemPrice)`, `idx_zip_price (L_Zip, L_SystemPrice)`, `idx_price (L_SystemPrice)`, `idx_listing_date (L_ListingDate)`. See [docs/week9-performance.md](docs/week9-performance.md).

**`rets_openhouse`**, one row per open-house event

| Column | Meaning |
|---|---|
| `id` | primary key |
| `L_ListingID` | which listing, matches `rets_property.L_ListingID` |
| `OpenHouseDate`, `OH_StartTime`, `OH_EndTime` | when |
| `all_data` | the raw feed record as JSON text; holds `OH_Date`, `OH_StartTime` (used for sorting) and `OpenHouseRemarks` |

**Relationship:** one property has zero or more open houses, `rets_property.L_ListingID` 1 ─ * `rets_openhouse.L_ListingID`. There is no foreign key constraint in the import, so the API checks the property exists before listing its open houses.

## Known issues

- `L_Photos` is text, not a JSON column; 211 rows hold `''` and some photo URLs return 404. The UI hides broken photos but the API still returns them.
- Some numeric columns come back as strings (e.g. `LM_Dec_3` is DECIMAL, so `"2.00"`). The frontend tolerates both.
- `beds`/`baths` filters with `0` are accepted and match everything.
- City and ZIP are exact matches: `irvine ` with a trailing space finds nothing.
- `COUNT(*)` runs on every list request; deep pages with no filters are slow on a large table.
- Favorites live in `localStorage` and keep a copy of each property, so a saved price can go stale.
- React 19 no longer checks `propTypes` at runtime; `PropertyCard.propTypes` documents the expected shape but won't warn.
- `PropertyDetailPage` has no component tests yet.
- The backend has no CORS setup; it relies on the Vite proxy. A production build served from another origin would need `cors()`.

## Future improvements

- Partial / case-insensitive city search with autocomplete.
- Keyset (cursor) pagination instead of `OFFSET` for deep pages.
- Server-side favorites with user accounts.
- Map view of all results.
- A production build setup (serve `frontend/dist` from Express, or deploy both with CORS).
- Tests for `PropertyDetailPage` and an end-to-end test (Playwright) against a seeded test database.

## Git workflow

- `main` holds released work. `develop` is the integration branch.
- Every change goes on a feature branch off `develop` (`feat/...`, `fix/...`, `refactor/...`, `test/...`, `docs/...`, `chore/...`) and is merged back with a pull request using [the template](.github/pull_request_template.md).
- Commit messages use `type(scope): short description` with types `feat`, `fix`, `refactor`, `test`, `docs`, `chore`.
