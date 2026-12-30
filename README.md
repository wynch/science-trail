# Science Trail

Fifty live experiments in one 3D voyage, from a rolling cart to the origin of life.

**Open it: https://wynch.github.io/science-trail/**

You stay where you are: each scene takes itself apart and the next one assembles around you, and objects carry over from one to the next (a cannonball becomes a cart, two carts become a star and its planet). Every stop is a simulation that runs in your browser and that you can change.

- **Seven parts, fifty stops.** Motion and energy, waves, heat and light, classical machinery, fields and spacetime, quantum and cosmos, chemistry, life.
- **Three ways to read it.** *Explore*: one question and a small quest per stop. *Study*: text, theory, graphs and experiments to try. *Expert*: every control, typed values, seeded and repeatable runs, data export, and an "Under the hood" page that says how each model is computed, where it breaks and what is still open.
- **Links between ideas.** 158 threads say which stop builds on which, with the shared equation where there is one.
- **Four languages.** English, French, Spanish and Brazilian Portuguese, switched from the page; it opens in your browser's language when that is one of the four.
- **A map when you want it.** The Overview shows all fifty stops as islands on a helix; the Voyage button switches between travelling in place and walking that trail.
- **A page per stop.** Each stop also has a light page in each language, `en/N.html`, `fr/N.html` and `es/N.html` (N from 1 to 50): its question, what you can change, the experiments to try, facts, limits and sources, with a link into the live scene. Printed, the page becomes a worksheet.

## How it is made

Plain HTML and JavaScript, no build step: `index.html` and the scripts in `js/`. It draws with [three.js](https://threejs.org/) r128, typesets with [MathJax](https://www.mathjax.org/) 3 and uses the Inter, JetBrains Mono and Space Grotesk fonts. Copies of all three are in `vendor/`, with their licences in `vendor/LICENSES.txt`, so the page loads nothing from other sites. "Use without internet", in the About panel, keeps every file in your browser (through `sw.js`) so the course opens with no connection. Progress and settings stay in your browser; there is no account and no server.

The pages per stop, their preview pictures, `sitemap.xml` and `robots.txt` are generated from the same island data as the live page, in the three languages.

To run it locally, serve the folder with any static server, for example:

```bash
python3 -m http.server 8000
```

## Accuracy

The models are simplified on purpose, and each stop's "Under the hood" page states its assumptions and limits. If you find an error, please [open an issue](https://github.com/wynch/science-trail/issues).
