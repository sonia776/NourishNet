<div align="center">

# 🌿 RE:PLATE (NourishNet)

### Surplus Food Rescue & Verified Handover Platform

[![Live Website](https://img.shields.io/badge/Live_Website-Visit_App-1f643a?style=for-the-badge&logo=vercel)](https://nourish-net-five.vercel.app/)
[![Frontend](https://img.shields.io/badge/React_19-Vite_8-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![Backend](https://img.shields.io/badge/FastAPI-Python_3.11-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Database](https://img.shields.io/badge/Supabase-PostgreSQL-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white)](https://supabase.com/)
[![Auth](https://img.shields.io/badge/Firebase-Auth_%26_Firestore-FFCA28?style=for-the-badge&logo=firebase&logoColor=black)](https://firebase.google.com/)

Connecting **Food Donors**, **Partner NGOs**, and **Rescue Volunteers** with rule-based pickup timers, OTP-confirmed handovers, live pickup/delivery routing, and bilingual (**English / हिंदी**) support.

</div>

---

## 📖 Overview

**RE:PLATE (NourishNet)** helps hostels, restaurants, event caterers, and households rescue edible surplus food before spoilage and coordinate end-to-end delivery to nearby NGOs through verified volunteers.

The application opens with an animated **`🌿 RE:PLATE` Logo-Portal intro**, supports three role-specific dashboards (**Donor**, **NGO**, **Volunteer**), and synchronizes listings across devices via **FastAPI + Supabase PostgreSQL**.

---

## 🔄 End-to-End Rescue Flow

```mermaid
flowchart LR
    A["🍲 Donor Lists Surplus Food<br/>(Multi-item + Safety Timer)"] --> B["🏛️ NGO Matches & Accepts<br/>(Capacity + Dietary Check)"]
    B --> C["🚴 Volunteer Confirms Pickup<br/>(Donor & NGO Contact + Route)"]
    C --> D["🔐 OTP Verification<br/>(Donor Pickup Handover)"]
    D --> E["✅ Verified Delivery<br/>(NGO OTP + Photo Proof)"]
```

---

## ✨ Key Implemented Features

### 1. 🔐 Authentication & Account-Scoped Views
- **Firebase Authentication & Email Verification**: Supports Donor, NGO, and Volunteer sign-up and sign-in (`Auth.jsx`) with verified-email checks before login and Firestore security rules (`firestore.rules`).
- **Branded Verification & Role Welcome Splash**: Customized verification confirmation feedback and a role-tailored welcome screen after sign-in.
- **Per-Account Dashboard Filtering**: Dashboards, metrics, and notification drawers filter activity and persistent read/dismiss (`✕`) state per logged-in user account.

### 2. 🍱 Donor Portal
- **Multi-Item Food Donations**: List one or more dishes with plate counts, category, dietary tag (`Vegetarian`, `Non-Vegetarian`, `Jain`), storage method, pickup address, and food photo.
- **Rule-Based Safety Countdown**: Calculates a pickup cutoff from cooking time, food category, and storage method, and blocks expired items from listing or pickup.
- **Two-Way NGO Coordination**: Browse open NGO requirements, send direct food offers inline, view ranked NGO matches by diet/capacity/distance (`matching.py`), and dismiss or archive cards.
- **Volunteer Tracking & Pickup Confirmation**: Shows assigned Volunteer's name, clickable phone link, and Pickup OTP (with email alerts when mail credentials are configured).

### 3. 🏛️ Partner NGO Portal
- **Capacity & Dietary Control**: Live capacity meter (`Used / Total / Remaining plates`) and diet filters (`All`, `Vegetarian`, `Non-Vegetarian`, `Jain`).
- **Priority Food Feed**: Incoming donor offers ranked by remaining pickup time, match score, and approximate distance.
- **Post Food Requirements**: Broadcast meal requirements to Donors with quantity, address, deadline, and contact phone.
- **Delivery Verification**: Displays assigned Volunteer info + clickable phone link, Delivery OTP, handover proof photo, and card archiving.

### 4. 🚴 Volunteer Rescue Portal & Dual-Phase Route Map
- **Direct Contact & Route Clarity**: Pickup requests and active tasks display Donor Pickup Address + **clickable Donor Phone (`tel:`)** and NGO Delivery Address + **clickable NGO Phone (`tel:`)** along with estimated distance (`~km`).
- **Interactive Dual-Phase Route Map (`RouteMap.jsx`)**: Powered by **Leaflet**, **OpenStreetMap**, and **OSRM driving geometry** (`Common Pickup Route` → `Common Delivery Route`), adjustable orders-per-trip batching, urgency-weighted routing (`route_optimizer.py`), and Google Maps navigation links.
- **Verified Handover**: Requires OTP confirmation at pickup and NGO OTP + delivery photo proof at drop-off, while blocking expired tasks.

### 5. 📊 Impact, Notifications, Contact & Bilingual UI
- **Impact Dashboard**: Tracks meals rescued, estimated waste diverted (`~0.35 kg/plate`), and estimated CO₂e avoided (`~0.875 kg CO₂e/plate`).
- **Notification Bell**: Account-scoped updates with desktop alert support, mark-all-read, and individual notification dismissal (`✕`).
- **Contact Us Mailer**: Vercel serverless contact endpoint (`api/send-contact.js`) + FastAPI route (`/api/contact`) + Firestore backup.
- **Bilingual Support**: Instant **English / हिंदी** toggle across the landing page, auth flow, dashboards, and maps.

---

## 🛡️ Rule-Based Food Safety Windows

Pickup cutoff windows are **conservative application rule defaults** (not laboratory-certified shelf-life tests). Users and NGOs must always inspect food freshness, temperature, and packaging before distribution.

| Food Category | Room Temperature | Hot Box / Insulated | Refrigerated / Chilled | Basis / Reference |
| :--- | :---: | :---: | :---: | :--- |
| **Cooked Food** | `2 hrs` | `4 hrs` | `12 hrs` | Room-temp `2h` and hot-held `4h` windows follow [FSSAI](https://fssai.gov.in/) / [Eat Right India](https://eatrightindia.gov.in/) Temperature Danger Zone (`5°C–60°C`) & Surplus Food Distribution guidelines; `12h` chilled window is a conservative same-shift app cap. |
| **Packed Food** | `12 hrs` | `12 hrs` | `24 hrs` | App-level heuristic window for sealed/packaged items (always verify printed expiry/use-by dates). |
| **Raw Food** | `8 hrs` | `8 hrs` | `24 hrs` | App-level heuristic window for unprepared raw ingredients pending cold/dry storage inspection. |

---

## 🧰 Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React 19, Vite 8, Custom CSS, Leaflet + OpenStreetMap + OSRM |
| **Backend API** | Python 3.11, FastAPI, Uvicorn, Pydantic, HTTPX |
| **Authentication** | Firebase Authentication & Firestore Security Rules |
| **Database** | Supabase PostgreSQL (PostgREST) with local SQLite (`replate.db`) fallback |
| **Email Delivery** | Vercel Serverless (`nodemailer` / Resend) + FastAPI mailer (`emailer.py`) |
| **Deployment** | Vercel (Frontend + `/api/send-contact`) & Render (FastAPI Backend) |

---

## 📁 Project Structure

```text
NourishNet/
├── api/
│   └── send-contact.js           # Vercel serverless Contact Us mailer
├── backend/
│   ├── main.py                   # FastAPI app, sync, matching, routing, auth & contact routes
│   ├── database.py               # Supabase + SQLite persistence, phone lookup & notifications
│   ├── supabase_db.py            # Supabase REST client
│   ├── supabase_schema.sql       # PostgreSQL schema & RLS lockdown policies
│   ├── matching.py               # Urgency, dietary, capacity & distance NGO matching
│   ├── route_optimizer.py        # Dual-phase pickup & delivery route optimizer
│   ├── emailer.py                # Branded OTP & verification email helper
│   ├── requirements.txt          # Python backend dependencies
│   └── .env.example              # Backend environment template
├── src/
│   ├── components/
│   │   ├── SiteIntro.jsx / .css  # 3D RE:PLATE Logo-Portal landing intro
│   │   ├── Auth.jsx / .css       # Firebase Auth, verification handler & role welcome splash
│   │   ├── DonorForm.jsx / .css  # Multi-item donations, NGO offers & safety timer
│   │   ├── NGO.jsx / .css        # Capacity bar, incoming ranking, requirements & Delivery OTP
│   │   ├── Volunteer.jsx / .css  # Pickup queue, OTP + photo handover & Donor/NGO call links
│   │   ├── RouteMap.jsx          # Interactive Leaflet + OSRM dual-phase route map
│   │   ├── NotificationBell.jsx  # Account-scoped notification drawer
│   │   ├── ImpactDashboard.jsx   # Meals rescued & CO₂e impact metrics
│   │   ├── ContactSection.jsx    # Bilingual Contact Us form
│   │   ├── Profile.jsx           # Role-specific profile viewer & editor
│   │   ├── SafeCountdown.jsx     # Live expiry countdown timer
│   │   ├── donationStore.js      # Shared reactive store synced with FastAPI backend
│   │   └── firebase.js / firestore.js
│   ├── App.jsx / App.css         # Landing page, navigation & language toggle
│   └── main.jsx
├── firestore.rules               # Firebase Firestore security rules
├── render.yaml                   # Render Web Service deployment blueprint
├── vercel.json                   # Vercel Vite SPA rewrite & security headers
└── .env.example                  # Frontend environment template
```

---

## 🚀 Local Setup Guide

**Prerequisites:** **Node.js 22.12+** and **Python 3.11+**

### 1. Clone the repository
```bash
git clone https://github.com/sonia776/NourishNet.git
cd NourishNet
```

### 2. Start the FastAPI backend
```bash
cd backend
cp .env.example .env
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```
- Without external DB env vars, the backend automatically uses local SQLite (`backend/replate.db`).
- For **Supabase PostgreSQL**, run [`backend/supabase_schema.sql`](backend/supabase_schema.sql) once in Supabase SQL Editor and add your private Supabase credentials in your local `.env` (never commit `.env` files).

### 3. Start the React frontend
Open a new terminal in the project root (using **Node.js 22.12+**):
```bash
cp .env.example .env
npm install
npm run dev
```
Open **[http://localhost:5173](http://localhost:5173)** in your browser.

---

## ☁️ Production Deployment

1. **Backend (Render)**:
   - Deploy `backend/` via [`render.yaml`](render.yaml) (`Start Command`: `uvicorn main:app --host 0.0.0.0 --port $PORT`).
   - Configure all server-side database, CORS (`ALLOWED_ORIGINS` / `ALLOWED_ORIGIN_REGEX`), and mail credentials directly in Render's **Environment Variables** dashboard (keep all private keys out of Git, README, client bundles, and screenshots).
2. **Frontend (Vercel)**:
   - Deploy repository root on Vercel (`Framework`: Vite, `Build`: `npm run build`, `Output`: `dist`).
   - Add `VITE_AI_API_URL` (Type: `Config`) pointing to your live Render URL, then redeploy.
3. **Firebase Console**:
   - Add your live Vercel domain under **Authentication → Settings → Authorized domains** and publish [`firestore.rules`](firestore.rules).

---

## ⚠️ Security & Scope Notes

- **Backend Token Verification**: Firebase Authentication and `firestore.rules` enforce verified login on the client/Firestore side, while FastAPI REST endpoints currently rely on client-passed account identifiers rather than server-verified Firebase ID tokens. Adding Firebase Admin JWT middleware on FastAPI routes is recommended before large-scale production use.
- **Secret Hygiene**: Keep all backend database secrets, SMTP app passwords, and API keys strictly in `.env` / host dashboards (`backend/.env` is gitignored). Never share real keys in `README.md`, commits, or screenshots.
- **Routing & Metrics**: Distances/ETAs use geocoded approximations + road winding heuristics, and CO₂e/weight figures are standard per-plate estimates.

---

<div align="center">

**Share Food. Reduce Waste. Deliver Hope.** 🌿

</div>
