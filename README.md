# Personal Daily GA & World Affairs Hub

Exam-focused General Awareness, Current Affairs & Static GK revision dashboard for **SBI, IBPS RRB Clerk Mains, RRB NTPC, Station Master, and State PSC Group 2**.

## Features
- **7 Complete Study & Practice Sub-Sections:** Government Schemes, Banking/RBI & Budget 2026–27, Recent Appointments, Global & National Indices, Awards & Honors, Summits & Military Exercises, and Static GK.
- **Exam-Only Daily World & India Digest:** Filters out non-exam noise and keeps RBI/Banking, PIB Schemes, Appointments, Railways/ISRO/Defence, Global Summits & Awards.
- **Spaced-Repetition Flashcards & Quiz Arena:** 47 built-in flashcards, 77 exam MCQs, Mistake Bank, custom cards, JSON backup, and optional local PIN lock.

## Hosting on GitHub Pages
1. Create a new repository on GitHub (e.g. `daily-ga-revision`) and push this folder:
   ```bash
   git remote add origin https://github.com/<YOUR_USERNAME>/daily-ga-revision.git
   git push -u origin main
   ```
2. In GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main` / `(root)` → Save**.
3. In GitHub: **Actions → Daily Exam Current Affairs Digest → Run workflow** once to populate today's `daily_digest.json` immediately (after that, it runs automatically every morning at 7:00 AM IST).

> **Privacy Note:** On GitHub Pages, your progress, streak, custom cards, Mistake Bank, and optional PIN lock are stored strictly in your own browser's `localStorage` (`personal_store.json` is excluded via `.gitignore`).

## Running Locally (Live Manual Refresh)
Double-click `start_hub.bat` or run:
```bash
node server.js
```
Then open `http://127.0.0.1:3000`.
