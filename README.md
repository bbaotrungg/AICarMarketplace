<div align="center">
  <img src="./public/cairlogo.png" alt="CAiR Motors Logo" width="180" />

  <h1>CAiR Motors</h1>
  <p><strong>Multimodal AI Car Appraisal & Visual Similarity Marketplace</strong></p>

  <p>
    Built with Next.js 15, PostgreSQL + <code>pgvector</code>, Gemini 2.5 Flash, and CLIP (<code>ViT-B-32</code>).<br />
    Upload 7 photos of your current vehicle to get an instant AI condition appraisal and visually similar showroom recommendations.
  </p>

  <p>
    <img src="https://img.shields.io/badge/Next.js-15.1.7-000000?style=flat-square&logo=next.js" alt="Next.js 15" />
    <img src="https://img.shields.io/badge/React-19-149ECA?style=flat-square&logo=react" alt="React 19" />
    <img src="https://img.shields.io/badge/PostgreSQL-pgvector-4169E1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL pgvector" />
    <img src="https://img.shields.io/badge/Gemini-2.5_Flash-8E75B2?style=flat-square&logo=googlegemini&logoColor=white" alt="Gemini 2.5 Flash" />
    <img src="https://img.shields.io/badge/Clerk-Auth-6C47FF?style=flat-square" alt="Clerk Auth" />
    <img src="https://img.shields.io/badge/Arcjet-Protected-111827?style=flat-square" alt="Arcjet Protected" />
  </p>
</div>

---

## Overview

**CAiR Motors** is a full-stack automotive marketplace designed around multimodal AI rather than static keyword forms. Buyers can evaluate a trade-in or current vehicle using 7 guided photos and immediately discover matching inventory through vector similarity search. Administrators get an AI-assisted ingestion pipeline that extracts vehicle specs, detects exterior damage, selects the best cover photo, and indexes visual embeddings automatically.

---

## Spotlight: AI-Powered Car Search

The core discovery experience in [`HomeSearch`](components/home-search.jsx) and [`processImageSearch`](actions/home.js) combines **multimodal LLM appraisal** with **CLIP vector similarity search** in PostgreSQL (`pgvector`).

### How the 7-Photo Appraisal & Search Works

1. **Guided 7-Slot Upload (`HomeSearch`)**
   Users toggle camera search from the main search bar and upload 7 ordered images (up to 10 MB each via `react-dropzone` with live previews):
   `1. Front` · `2. Rear` · `3. Left side` · `4. Right side` · `5. Interior (front seats/overview)` · `6. Interior (other details)` · `7. Odometer`

2. **Structured Vehicle Appraisal (`Gemini 2.5 Flash`)**
   The server action validates all 7 images, enforces IP-based rate limiting via Arcjet (`tokenBucket`: 10 requests/hour), and sends the ordered image set to `gemini-2.5-flash` to extract a structured JSON appraisal:
   - **Identity & Usage:** `make`, `model`, `year`, `color`, and `mileage` (read from the odometer image)
   - **Condition & Valuation:** `bodyCondition`, `interiorCondition`, `notableDamage[]`, `estimatedPriceUSD`, and `confidence` score (`0.0–1.0`)

3. **Visual Similarity Matching (`CLIP ViT-B-32` + `pgvector`)**
   - Generates a 512-dimensional appearance embedding from the front exterior photo using `sentence-transformers/clip-ViT-B-32` via Hugging Face Router.
   - Queries `Car.appearanceVector` (`Unsupported("vector(512)")`) in PostgreSQL ordered by `_cosine_distance` across `AVAILABLE` inventory to return up to 6 visually similar vehicles.

4. **Resilient Structured Fallback**
   If no vector-indexed matches are found (or `HUGGINGFACE_API_KEY` is not configured), the search falls back to querying `AVAILABLE` vehicles matching the extracted `make` within `0.6x–1.6x` of `estimatedPriceUSD`, broadening to `0.8x–1.2x` across makes if fewer than 3 results are returned.

```mermaid
flowchart LR
    A[User uploads 7 ordered photos] --> B[Arcjet Rate Limit & Shield]
    B --> C[Gemini 2.5 Flash Appraisal]
    C --> D[Extracted Specs, Condition & Est. USD Value]
    A --> E[Front Photo -> CLIP ViT-B-32]
    E -->|512-dim vector| F[(PostgreSQL pgvector Cosine Distance)]
    F -->|Matches found| G[Top 6 Visually Similar Cars]
    F -->|No vector matches| H[Fallback: Make + Price Range Query]
    H --> G
```

---

## Implemented Features

### Buyer & Marketplace Experience
- **Hybrid Search & Filtering:** Keyword search across `make`, `model`, and `description`, paired with dynamic filters (`make`, `bodyType`, `fuelType`, `transmission`, price range), sorting (`newest`, `priceAsc`, `priceDesc`), and pagination (`actions/car-listing.js`).
- **Vehicle Detail & EMI Calculator:** Full vehicle specs, gallery, and an interactive monthly installment estimator (`app/(main)/cars/[id]/_components/emi-calculator.jsx`).
- **Saved Cars (Wishlist):** Authenticated users can bookmark and manage favorite vehicles (`/saved-cars`).
- **Test Drive Reservations:** Online booking against dealership working hours with user reservation history and cancellation (`/test-drive/[id]`, `/reservations`).

### AI-Assisted Admin Ingestion & Operations
- **AI Listing Extraction (`processCarImageWithAI`):** Analyzes 7 admin-uploaded photos with `gemini-2.5-flash` to pre-fill vehicle specs, generate a 2–3 sentence English listing description, pick the best exterior cover image (`bestThumbnailIndex`), and populate `aiAnalysis`.
- **Automated Exterior Damage Detection (`addCar`):** Runs `beingamit99/car_damage_detection` via Hugging Face Router across the 4 exterior views (front, rear, left, right) to flag `Crack`, `Scratch`, `Flat Tire`, `Dent`, `Glass Shatter`, or `Broken Lamp` above a `0.5` confidence threshold.
- **Automatic Vector Indexing (`addCar`):** Computes and stores the 512-dim `CLIP ViT-B-32` `appearanceVector` in PostgreSQL and uploads all 7 images to Supabase Storage (`car-images` bucket).
- **Admin Dashboard (`/admin`):** Inventory management (create, search, delete, status & featured toggles), test drive status workflow (`PENDING`, `CONFIRMED`, `COMPLETED`, `CANCELLED`, `NO_SHOW`), dealership hours configuration, and user role management (`USER` / `ADMIN`).

### Security & Access Control
- **Arcjet Edge Protection (`middleware.js`, `lib/arcjet.js`):** Global `shield` and `detectBot` (allowing search engine crawlers) chained before Clerk auth, plus per-IP `tokenBucket` rate limiting on AI image search.
- **Clerk Authentication:** Role-gated routes for `/admin(.*)`, `/saved-cars(.*)`, and `/reservations(.*)`.

---

## Tech Stack & Architecture

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| **Framework** | Next.js 15 (`App Router`, Server Actions), React 19 | Full-stack rendering, server actions, routing |
| **Styling & UI** | Tailwind CSS, shadcn/ui (Radix UI), Lucide Icons | Component system and responsive layout |
| **Database & Vector** | PostgreSQL + `pgvector`, Prisma ORM (`6.4.1`) | Relational data + 512-dim cosine similarity search |
| **AI & Vision** | Google Gemini (`gemini-2.5-flash`), Hugging Face (`clip-ViT-B-32`, `car_damage_detection`) | Multimodal appraisal, damage detection, visual embeddings |
| **Storage** | Supabase Storage (`@supabase/supabase-js`) | Hosting 7-image vehicle galleries (`car-images` bucket) |
| **Auth & Security** | Clerk, Arcjet (`@arcjet/next`) | Authentication, RBAC, bot/shield protection, rate limiting |

---

## Project Structure

```text
AICarMarketplace/
├── actions/                  # Next.js Server Actions
│   ├── home.js               # Featured cars & 7-image AI search (Gemini + CLIP)
│   ├── cars.js               # Admin AI extraction, HF damage detection, CLIP indexing, CRUD
│   ├── car-listing.js        # Marketplace filters, pagination, wishlist, car details
│   ├── test-drive.js         # Test drive booking & user reservations
│   ├── admin.js              # Admin dashboard metrics & booking status updates
│   └── settings.js           # Dealership info, working hours, user roles
├── app/
│   ├── (admin)/admin/        # Protected admin portal (cars, test-drives, settings)
│   ├── (auth)/               # Clerk sign-in and sign-up routes
│   ├── (main)/               # Marketplace routes (cars, saved-cars, reservations, test-drive)
│   └── page.js               # Landing page with HomeSearch hero & featured inventory
├── components/
│   ├── home-search.jsx       # Text search + 7-slot AI image appraisal & similarity UI
│   ├── car-card.jsx          # Reusable vehicle card
│   └── ui/                   # shadcn/ui primitives
├── lib/
│   ├── arcjet.js             # Token bucket rate limiter for AI search
│   ├── prisma.js             # Prisma client singleton
│   ├── supabase.js           # Supabase server client
│   └── helpers.js            # Data serialization helpers
├── prisma/
│   ├── schema.prisma         # User, Car (with vector(512)), DealershipInfo, TestDriveBooking
│   └── migrations/           # Database migration history
└── middleware.js             # Arcjet shield/bot detection + Clerk route protection
```

---

## Getting Started

### Prerequisites
- **Node.js** 18+ and `npm`
- **PostgreSQL** database with the **`pgvector`** extension enabled (e.g., Supabase)
- **Supabase Storage** bucket named `car-images` (public read access)
- API keys for **Clerk**, **Google Gemini**, **Hugging Face**, and **Arcjet**

### 1. Clone & Install

```bash
git clone https://github.com/bbaotrungg/AICarMarketplace.git
cd AICarMarketplace
npm install
```

### 2. Configure Environment Variables

Create a `.env` file in the project root:

```env
# PostgreSQL (Supabase / pgvector)
DATABASE_URL=
DIRECT_URL=

# Supabase Storage
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=

# Clerk Authentication
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=
CLERK_SECRET_KEY=
NEXT_PUBLIC_CLERK_SIGN_IN_URL=/sign-in
NEXT_PUBLIC_CLERK_SIGN_UP_URL=/sign-up
NEXT_PUBLIC_CLERK_AFTER_SIGN_IN_URL=/onboarding
NEXT_PUBLIC_CLERK_AFTER_SIGN_UP_URL=/onboarding

# AI & Vision
GEMINI_API_KEY=
HUGGINGFACE_API_KEY=

# Security & Rate Limiting
ARCJET_KEY=
```

> **Note:** `HUGGINGFACE_API_KEY` is required for CLIP visual similarity search and exterior damage detection. If omitted, AI image search automatically falls back to Gemini make/price matching.

### 3. Database Setup & Run

```bash
npx prisma generate
npx prisma migrate deploy
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Roadmap (Planned)

- **Dedicated AI Inspection Panel on Car Details:** Surface stored `aiAnalysis` fields (`notableDamage`, `interiorHighlights`, `detectedDamageHF`) directly in the buyer-facing detail view.
- **Embedding Backfill Utility:** Admin/CLI script to generate `appearanceVector` for legacy listings added without CLIP embeddings.
- **Multi-Dealership Support:** Expand `DealershipInfo` beyond the single-dealership default configuration.
