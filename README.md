<div align="center">

# 🌿 RE:PLATE (NourishNet)

### Real-Time Surplus Food Rescue & Verified Handover Platform

[![Live Website](https://img.shields.io/badge/Live_Website-Visit_App-1f643a?style=for-the-badge&logo=vercel)](https://nourish-net-five.vercel.app/)
[![Frontend](https://img.shields.io/badge/React_19-Vite_8-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![Backend](https://img.shields.io/badge/FastAPI-Python_3.11-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Database](https://img.shields.io/badge/Supabase-PostgreSQL-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white)](https://supabase.com/)
[![Auth](https://img.shields.io/badge/Firebase-Auth_%26_Firestore-FFCA28?style=for-the-badge&logo=firebase&logoColor=black)](https://firebase.google.com/)

Connecting **Food Donors**, **Partner NGOs**, and **Rescue Volunteers** with rule-based food safety windows, dual-OTP handover verification, live pickup/delivery route optimization, and bilingual (**English / हिंदी**) support.

</div>

---

## 📖 Overview

**RE:PLATE (NourishNet)** helps hostels, restaurants, event caterers, and households rescue edible surplus food before spoilage and coordinate end-to-end delivery to nearby NGOs through verified volunteers.

The platform opens with an animated **3D `🌿 RE:PLATE` Logo-Portal intro**, enforces strict per-account authentication and data isolation across all three roles (**Donor**, **NGO**, **Volunteer**), and syncs live updates across devices via **FastAPI + Supabase PostgreSQL**.

---

## 🔄 End-to-End Rescue Flow

```mermaid
flowchart LR
    A["🍲 Donor Lists Surplus Food<br/>(Multi-item + Safety Timer)"] --> B["🏛️ NGO Matches & Accepts<br/>(Capacity + Dietary Check)"]
    B --> C["🚴 Volunteer Confirms Pickup<br/>(Sees Donor & NGO Phone + Route)"]
    C --> D["🔐 Pickup Handover<br/>(4-Digit Donor OTP)"]
    D --> E["✅ NGO Delivery Verified<br/>(4-Digit NGO OTP + Photo Proof)"]
```

---

## ✨ Key Implemented Features

### 1. 🔐 Authentication, Security & Account Isolation
- **Strict Role-Based Auth (`Donor`, `NGO`, `Volunteer`)**: Powered by Firebase Authentication (`Auth.jsx`) with mandatory email verification before login and Firestore security rules (`firestore.rules`).
- **Branded Verification & Post-Login Splash**: Branded verification links/landing confirmation plus a personalized full-screen welcome screen tailored to each role before entering the dashboard.
- **Per-Email Data Privacy**: Each logged-in Donor, NGO, and Volunteer sees only their own listings, accepted tasks, metrics, and role/email-scoped notifications with persistent read/dismiss (`✕`) tracking.

### 2. 🍱 Donor Portal
- **Multi-Item Food Donations**: Add one or multiple food dishes with individual plate counts, category, dietary tag (`Vegetarian`, `Non-Vegetarian`, `Jain`), storage condition, pickup address, and food photo.
- **Rule-Based Food Safety Countdown**: Automatically calculates safe pickup deadlines from cooking time, category, and storage method, and blocks expired food from being listed or picked up.
- **Two-Way NGO Coordination**: View open NGO food requirements, accept/send direct food offers inline, rank best NGO matches by diet/capacity/distance (`matching.py`), and permanently dismiss or archive completed cards.
- **Live Volunteer Tracking & Pickup OTP**: Displays assigned Volunteer's name, clickable phone number, and the 4-digit **Pickup OTP** (also emailed to the Donor's login email when SMTP is configured).

### 3. 🏛️ Partner NGO Portal
- **Capacity & Dietary Control**: Live capacity meter (`Used / Total / Remaining plates`) and diet filters (`All`, `Vegetarian`, `Non-Vegetarian`, `Jain`).
- **Urgency-Ranked Food Feed**: Incoming donor food offers ranked by remaining safe time, match score, and approximate pickup distance.
- **Post Food Requirements**: Broadcast urgent meal requirements to Donors with quantity, address, deadline, and contact phone.
- **Delivery OTP & Photo Proof**: View assigned Volunteer details + clickable phone, share **Delivery OTP** at handover, inspect verified delivery proof photo, and archive delivered cards.

### 4. 🚴 Volunteer Rescue Portal & Dual-Phase Route Map
- **Complete Route & Contact Visibility**: Every pickup request and active rescue card shows Pickup Donor Address + **Donor Phone (`tel:`)** and Delivery NGO Address + **NGO Phone (`tel:`)** alongside estimated route distance (`~km`).
- **Interactive Dual-Phase Route Map (`RouteMap.jsx`)**: Built with **Leaflet**, **OpenStreetMap**, and **OSRM driving geometry** (`Phase 1: Common Pickup Route` → `Phase 2: Common Delivery Route`), configurable orders-per-trip batching, urgency-weighted route optimization (`route_optimizer.py`), and direct **Google Maps** navigation links.
- **Verified Two-Step Handover**: Enforces Donor **Pickup OTP** (`Assigned → Picked Up`) and NGO **Delivery OTP + live Photo Proof** (`Picked Up → Delivered`), blocking any expired tasks.

### 5. 📊 Impact, Notifications, Contact & Bilingual UI
- **Impact Dashboard**: Tracks meals rescued, estimated food waste diverted (`~0.35 kg/plate`), and estimated CO₂e avoided (`~0.875 kg CO₂e/plate`).
- **Real-Time Notification Bell**: Role/email-filtered updates with desktop alert support, unread badge, mark-all-read, and individual notification removal (`✕`).
- **Contact Us Mailer**: Vercel serverless contact function (`api/send-contact.js` supporting Resend HTTP API & Gmail SMTP) + FastAPI endpoint (`/api/contact`) + Firestore backup.
- **Bilingual Interface**: Instant **English / हिंदी** toggle across the landing page, auth flow, dashboards, and map views.

---

## 🛡️ Food Safety Rules (Conservative Windows)

Safety cutoff times are governed strictly by validated food-handling rules (never guessed):

| Food Category | Room Temperature | Hot Box / Insulated | Refrigerated / Chilled |
| :--- | :---: | :---: | :---: |
| **Cooked Food** | `2 hrs` | `4 hrs` | `12 hrs` |
| **Packed Food** | `12 hrs` | `12 hrs` | `24 hrs` |
| **Raw Food** | `8 hrs` | `8 hrs` | `24 hrs` |

---

## 🧰 Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React 19, Vite 8, Custom CSS, Leaflet + OpenStreetMap + OSRM |
| **Backend API** | Python 3.11, FastAPI, Uvicorn, Pydantic, HTTPX |
| **Authentication** | Firebase Authentication (Email Verification + Role Enforcement) & Firestore Rules |
| **Database** | Supabase PostgreSQL (via PostgREST service role) with local SQLite (`replate.db`) fallback |
| **Email Delivery** | Vercel Serverless (`nodemailer` / Resend) + FastAPI SMTP mailer (`emailer.py`) |
| **Deployment** | Vercel (Frontend + `/api/send-contact`) & Render (FastAPI Backend) |

---

## 📁 Project Structure

```text
NourishNet/
├── api/
│   └── send-contact.js           # Vercel serverless Contact Us mailer
├── backend/
│   ├── main.py                   # FastAPI app, sync APIs, matching, routing, auth & contact routes
│   ├── database.py               # Supabase + SQLite persistence, isolation, phone & OTP notifications
│   ├── supabase_db.py            # Supabase REST helper (service_role)
│   ├── supabase_schema.sql       # PostgreSQL tables & RLS lockdown policies
│   ├── matching.py               # Urgency, dietary, capacity & distance NGO matching engine
│   ├── route_optimizer.py        # Dual-phase pickup & delivery route batch optimizer
│   ├── emailer.py                # Formatted OTP & email verification sender
│   ├── requirements.txt          # Python backend dependencies
│   └── .env.example              # Backend environment template
├── src/
│   ├── components/
│   │   ├── SiteIntro.jsx / .css  # 3D RE:PLATE Logo-Portal landing intro
│   │   ├── Auth.jsx / .css       # Firebase Auth, verification handler & role welcome splash
│   │   ├── DonorForm.jsx / .css  # Multi-item donation listing, NGO offers & safety timer
│   │   ├── NGO.jsx / .css        # Capacity bar, incoming ranking, requirements & Delivery OTP
│   │   ├── Volunteer.jsx / .css  # Pickup queue, OTP + photo handover & Donor/NGO call links
│   │   ├── RouteMap.jsx          # Interactive Leaflet + OSRM dual-phase route map
│   │   ├── NotificationBell.jsx  # Persistent per-user notification drawer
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

**Prerequisites:** Node.js `20+` (or `22+`) and Python `3.11+`

### 1. Clone the repository
```bash
git clone https://github.com/sonia776/NourishNet.git
cd NourishNet
```

### 2. Configure & start the FastAPI backend
```bash
cd backend
cp .env.example .env
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```
- Without `SUPABASE_URL`, the backend automatically runs using local SQLite (`backend/replate.db`).
- For **Supabase Postgres**, run [`backend/supabase_schema.sql`](backend/supabase_schema.sql) once in Supabase SQL Editor and add `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` to `backend/.env`.

### 3. Configure & start the React frontend
Open a new terminal in the project root:
```bash
cp .env.example .env
npm install
npm run dev
```
Open **[http://localhost:5173](http://localhost:5173)** in your browser.

---

## ☁️ Production Deployment

1. **Backend (Render)**:
   - Deploy `backend/` using [`render.yaml`](render.yaml) (`Start Command`: `uvicorn main:app --host 0.0.0.0 --port $PORT`).
   - Add environment variables: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ALLOWED_ORIGINS` (your Vercel URL), `ALLOWED_ORIGIN_REGEX`, `CONTACT_RECEIVER_EMAIL`, and email credentials.
2. **Frontend (Vercel)**:
   - Deploy repository root on Vercel (`Framework`: Vite, `Build`: `npm run build`, `Output`: `dist`).
   - Add `VITE_AI_API_URL` (Type: `Config`) pointing to your Render backend URL, then redeploy.
3. **Firebase Console**:
   - Add your live Vercel domain under **Authentication → Settings → Authorized domains** and publish [`firestore.rules`](firestore.rules).

---

<div align="center">

**Share Food. Reduce Waste. Deliver Hope.** 🌿

</div>
