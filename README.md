# Daily Tracker

A personal health tracker that runs in your browser: calories, workouts, water, no-sugar streak, medicines, sleep, mood and stress, daily motivation, and an optional free AI coach. No install, no account, no build step. All data stays in your browser's localStorage.

## How to open it

**Quickest:** double-click `index.html`. It opens in Chrome or Edge and everything works.

**Recommended** (lets you install it as an app and makes notifications more reliable):

```bash
cd DailyTracker
python -m http.server 8000
```
Then open http://localhost:8000. In Chrome or Edge, click the install icon in the address bar to install it as a desktop app.

**On your phone:** host the folder for free on GitHub Pages or Netlify, open the link in Chrome on Android, then use *Add to Home screen*.

## Look & feel

A violet-and-lime design inspired by the "FitBody" fitness UI kit on Figma Community, rebuilt from scratch in HTML/CSS with no assets copied, set on ink-in-water backgrounds. Headings and big numbers use Instrument Serif and everything else uses Instrument Sans.

- **Ink backgrounds:** original artwork made for this app by `tools/ink.py`, which simulates ink sinking and swirling through water. It shows as pale smoke on black in the dark theme and black ink on paper in the light theme.

![Home, medicines, a ringing reminder, and the light theme](screenshots/app-screens.png)

- **Logo:** a lime tile with a bold "DT", a purple offset shadow and speed lines. It is used for the app icon, splash screen, setup screen and header. On launch the tile pops in, the letters slide in, the speed lines streak out and a glint crosses it; the small header logo glints every few seconds. The earlier progress-ring version is kept in `icons/logo-alt-ring.svg`.
- **Scroll wheels everywhere:** 3D drum pickers like iOS for age, weight, times, medicine reminders and every dropdown. A ruler for height and workout minutes, a big-number wheel for stress, a scrolling date strip, and bottom-sheet pickers for food quantities, water amounts and steps. They work with touch, mouse wheel, mouse drag and the arrow keys, and phones that support it give a small vibration on each step.
- **Animations:** an animated splash logo, staggered screen entrances, counting-up numbers, progress rings and bars that fill smoothly, list rows that pop in or slide away, tap ripples, a sliding tab indicator, a glass header that shrinks as you scroll, water waves and bubbles, "+250 ml" labels that float up, confetti for milestones, a medicine check that draws itself, typing dots for the coach, and slide transitions in the setup wizard.
- **Accessibility:** if "Reduce motion" is on in your phone or computer settings, decorative animations are switched off automatically.
- **Light theme:** use the half-sun button.

## Android app

The same app is also built as an Android app (in `native/`, using [Capacitor](https://capacitorjs.com)), so reminders can ring like an alarm even when the app is closed or the phone is locked.

**Install:** on your phone, open the [latest release](https://github.com/duddet01/Daily_Tracker/releases/latest), download `DailyTracker.apk` and open it. Android will ask you to allow your browser to install apps; allow it once. A newer build installs over the old one and keeps your data. The app keeps its own data, separate from the website: use **Profile → Export backup** in one and **Import backup** in the other to move it across.

**Reminders:** medicines (grouped when several are due together, with a nudge 30 minutes later if not marked as taken), water every N minutes while you're awake until the day's goal, and a wind-down reminder before bed. They're planned a week ahead and refreshed whenever you change something. They ring like an alarm clock: the app's own Android code (`native/android/app/src/main/java/.../`) sets the alarms, and when one goes off it plays the ringtone itself on the **alarm** stream (so it rings with the app closed, the phone locked or on silent) and shows a notification with **Taken**, **Log 250 ml**, **Snooze 10 min** and **Stop** buttons. Those buttons work without opening the app; the answer is applied the next time it opens. Alarms are set again after a restart. The ringtone is one of the six built-in tones (rendered by `native/tools/make_tones.py`) or your own sound (the first 30 seconds, kept inside the app). **Profile → Reminder check** shows anything on the phone that could stop reminders (notifications, exact timing, battery saving, alarm volume) with a button to fix each.

**Build:** every push to `main` runs `.github/workflows/android.yml`, which copies the web app into the Android project, builds a signed APK, checks on an Android 14 emulator that reminders really ring (app open, app killed, the Taken button; `native/tools/device_test.py`), and publishes it as a release. To build it yourself: install Node 22+, JDK 21 and the Android SDK, then run `npm ci && npm run apk` in `native/`. The signing key in `native/android/app/` exists only so updates install over each other; it is not a store key.

## Features → checklist

| # | Your requirement | Where |
|---|---|---|
| 1 | Food from a typed prompt, daily calorie total, detailed deficit analysis | **Food** tab + **Today** dashboard |
| 2 | Workout log (type, time, intensity) with calories burned, plus a stopwatch and steps | **Workout** |
| 3 | Gender, age, height, weight, activity, goal (deficit / maintain / muscle gain) | **Profile** |
| 4 | Water tracker + reminders; no-sugar streak | **Water & Sugar** |
| 5 | Medicine schedule, tick-off and reminders, 7-day adherence | **Medicines** |
| 6 | Motivational quote of the day | Top of **Today** |
| 7 | Free AI agent | **AI Coach** (works offline; optional free API) |
| 8 | Sleep: tap start/stop, or enter times manually | **Sleep** |
| 9 | Mood and stress check-ins, breathing, meditation timer, guided yoga, pranayama | **Mind** |

## How the numbers are calculated

- **BMR:** Mifflin–St Jeor equation.
- **Maintenance:** BMR × activity level (activity outside logged workouts) + workout calories + steps above your usual baseline.
- **Target:** maintenance − 250 / 500 / 750 kcal for fat loss (never below 1200 kcal for women or 1500 for men), or + 200 / 300 / 450 for muscle gain.
- **Workout burn:** (MET − 1) × 3.5 × kg ÷ 200 × minutes. Resting burn is already counted in maintenance, so it isn't counted twice.
- **Protein:** 1.8 g/kg when cutting or bulking, 1.2 g/kg for maintenance.
- **Water:** 35 ml × kg + 10 ml per workout minute.
- **Weekly projection:** average daily balance × 7 ÷ 7700 kcal per kg.

Food values are typical home-style estimates (about 200 foods, mostly Indian). Expect ±10–20%. Use the weekly trend, not any single day.

## Food prompt tips

The parser understands quantities and units:
`2 roti, 1 bowl dal, 200g rice and a banana` · `half a bowl paneer butter masala` · `1 plate pani puri` · `chai no sugar` · `2 glasses of water` (goes to the water tracker).

Anything it doesn't recognise is flagged. You can add it once as a custom food and it will be recognised from then on. If you connect an AI, unrecognised items are looked up automatically. You can also tick **Use AI** to let the AI read the whole prompt.

## Free AI setup (optional)

Go to Profile → *Free AI coach setup*, then:

- **Google Gemini:** get a free key at https://aistudio.google.com/apikey, choose "Google Gemini", paste the key, and click **Fetch models**. Pick a "flash" model, then **Test connection**.
- **Groq:** free key at https://console.groq.com/keys.
- **OpenRouter:** free key at https://openrouter.ai/keys; pick a model ending in `:free`.
- **Ollama:** fully local and private. Install Ollama, run `ollama pull llama3.2`, and allow the browser to reach it by setting the environment variable `OLLAMA_ORIGINS=*` before starting Ollama.

The coach sends the AI a short summary of the day (profile, food, workouts, water, sleep, mood) so its answers are personal. Free tiers may use your prompts to improve their models, so check each provider's terms. Without a key, the built-in offline coach still answers questions about meals, protein, deficit, workouts, sleep, stress and sugar.

## Reminders

Reminders for water, medicines and bedtime fire while the app is open in a tab or installed as an app. Click **Allow notifications** in Profile to get system pop-ups. A browser web app can't wake itself when fully closed, so keep it pinned in a background tab.

## Files

```
index.html            layout
css/styles.css        styling (light + dark)
js/icons.js           icon set (Lucide)
js/fx.js              animations, confetti, haptics, logo
js/wheel.js           scroll-wheel pickers and bottom sheets
css/motion.css        animation and picker styles
js/data.js            food database, exercises (MET), yoga, breathing, quotes
js/app.js             all logic
manifest.webmanifest  install-as-app metadata
sw.js                 offline cache + notification clicks
icon.svg, icons/      app icons
fonts/                Instrument Sans and Instrument Serif font files
images/               ink background masks (portrait and landscape)
tools/ink.py          generator for the ink backgrounds
```

To add foods permanently, add a row to `FOOD_ROWS` in `js/data.js`:
`["Name", "alias|alias", "unit", grams, kcal, protein, carbs, fat, "s" if sugary]`.

Back up your data with **Export backup** in Profile. Clearing browser data erases it.

## Credits

- Icons: [Lucide](https://lucide.dev) (ISC License; see `LICENSE-lucide.txt`)
- Fonts: [Instrument Sans](https://github.com/Instrument/instrument-sans) and [Instrument Serif](https://github.com/Instrument/instrument-serif) by Instrument (SIL Open Font License 1.1), self-hosted in `fonts/`
- Design inspiration: "Fitness App UI Kit (FitBody)" by Vectorfair on Figma Community

*Not medical advice. Talk to a doctor before big diet changes or anything about medicines.*
