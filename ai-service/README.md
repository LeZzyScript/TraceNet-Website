---
title: TraceNet AI Service
emoji: 🔎
colorFrom: blue
colorTo: indigo
sdk: docker
app_port: 7860
pinned: false
---

# TraceNet AI Service

FastAPI service for TraceNet's AI-Assisted Matching Engine: DeepFace (Facenet512) facial
embeddings compared by cosine similarity (80%) and spaCy description similarity (20%).

- `GET /health` — service status (public)
- `POST /match` — facial + description similarity for a missing / found report pair
- `POST /embed` — Facenet512 embeddings for a report's photos

`/match` and `/embed` require the `X-TraceNet-Key` header when the `AI_SERVICE_KEY` secret is set.
The TraceNet web app (Vercel) sends it from its server-side `AI_SERVICE_KEY` environment variable.

Deploy: `python scripts/deploy_ai_service.py` from the TraceNet repository (see that file).
