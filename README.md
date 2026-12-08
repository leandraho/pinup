# Pinup (local prototype)

**Live:** https://leandraho.github.io/pinup/

The Pinup test prototype, running on its own page instead of as a Claude artifact.

## Run it

Easiest: double-click `start-pinup.bat`. It opens http://localhost:5173 and keeps the page running until you close its black window.

Or, from this folder:

```powershell
python -m http.server 5173
```

Then open http://localhost:5173. You can also just double-click `index.html`.

## Change it

- The screens live in `src/Main.dc.html` (the app) and `src/StudyPage.dc.html` (the sample project pages).
- After editing either file, rebuild `index.html`:

```powershell
python build.py
```

- `dc-runtime.js` is the small renderer that turns those screen files into a live page. You shouldn't need to touch it.

Audio, transcripts and the phone camera are still simulated, the same as in the artifact.
