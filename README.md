<div align="center">

# 🍱 NourishNet (RE:PLATE)

### Rescuing surplus food and delivering it to people who need it

[![Live App](https://img.shields.io/badge/Live_App-Visit-2e7d32?style=for-the-badge)](https://nourish-net-five.vercel.app/)

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-Python-009688?logo=fastapi&logoColor=white)
![Firebase](https://img.shields.io/badge/Firebase-Auth-FFCA28?logo=firebase&logoColor=black)
![Supabase](https://img.shields.io/badge/Supabase-Postgres-3ECF8E?logo=supabase&logoColor=white)

</div>

---

## 📖 About

NourishNet connects **food donors**, **NGOs** and **volunteers** so that surplus food reaches people instead of going to waste. The app is available in **English** and **Hindi**.

## 🔄 How It Works

```mermaid
flowchart LR
    A[🍲 Donor lists food] --> B[🏛️ NGO accepts]
    B --> C[🛵 Volunteer picks up<br/>with Donor OTP]
    C --> D[✅ Delivered<br/>with NGO OTP]
```

## ✨ Features

| | Feature | Description |
|---|---|---|
| 📸 | **AI Food Detection** | Suggests food type and plate count from a photo |
| ⏱️ | **Safety Timer** | Sets a pickup deadline from food type and storage |
| 🤝 | **NGO Matching** | Ranks by diet, quantity, distance and urgency |
| 🔐 | **OTP Verification** | Confirms pickup and delivery |
| 🗺️ | **Route Map** | Shows urgent pickups first |
| 🔔 | **Notifications** | Keeps users updated |
| 📊 | **Impact Dashboard** | Tracks the difference made |

## 🛡️ Food Safety Windows

| Food Type | Room Temp | Hot Box | Refrigerated |
|---|:---:|:---:|:---:|
| Cooked | 2 hrs | 4 hrs | 12 hrs |
| Packed | 12 hrs | 12 hrs | 24 hrs |
| Raw | 8 hrs | 8 hrs | 24 hrs |

## 🧰 Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | React, Vite, Leaflet |
| **Backend** | Python, FastAPI |
| **AI** | YOLOv8, OpenCV, Gemini (optional) |
| **Authentication** | Firebase |
| **Database** | SQLite / Supabase |
| **Hosting** | Vercel, Render |

## 🚀 Getting Started

**Requirements:** Node.js 22.12+ and Python 3.11+

**1. Clone the repository**

```bash
git clone https://github.com/sonia776/NourishNet.git
cd NourishNet
```

**2. Start the backend**

```bash
cd backend
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

**3. Start the frontend** (new terminal, project root)

```bash
npm install
npm run dev
```

Open **http://localhost:5173** 🎉

> 💡 API keys are optional for local use. See `backend/.env.example`.

## 📁 Project Structure

```
NourishNet/
├── api/          # Contact email function
├── backend/      # FastAPI server and AI models
├── src/          # React frontend
├── render.yaml   # Backend deployment
└── vercel.json   # Frontend deployment
```

## ⚠️ Limitations

- Prototype, not yet ready for real personal data
- Distances are approximate
- Plate counts are estimates

---

<div align="center">

**Share food. Reduce waste. 💚**

</div>
