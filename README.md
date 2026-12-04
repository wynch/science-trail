# Science Trail

Fifty live experiments in one 3D voyage, from a rolling cart to the origin of life.

**Open it: https://wynch.github.io/science-trail/**

You stay where you are: each scene takes itself apart and the next one assembles around you, and objects carry over from one to the next (a cannonball becomes a cart, two carts become a star and its planet). Every stop is a simulation that runs in your browser and that you can change.

- **Six parts, fifty stops.** Foundations, classical machinery, fields and spacetime, quantum and cosmos, chemistry, life.
- **Three ways to read it.** *Explore*: one question and a small quest per stop. *Study*: text, theory, graphs and experiments to try. *Expert*: every control, typed values, seeded and repeatable runs, data export, and an "Under the hood" page that says how each model is computed, where it breaks and what is still open.
- **Links between ideas.** 151 threads say which stop builds on which, with the shared equation where there is one.
- **Three languages.** English, French and Spanish, switched from the page; it opens in your browser's language when that is one of the three.
- **A map when you want it.** The Overview shows all fifty stops as islands on a helix; the Voyage button switches between travelling in place and walking that trail.

## How it is made

Plain HTML and JavaScript, no build step: `index.html` and the scripts in `js/`. It draws with [three.js](https://threejs.org/) r128 and typesets with [MathJax](https://www.mathjax.org/) 3, both loaded from public CDNs, so it needs a network connection. Progress and settings stay in your browser; there is no account and no server.

To run it locally, serve the folder with any static server, for example:

```bash
python3 -m http.server 8000
```

## Accuracy

The models are simplified on purpose, and each stop's "Under the hood" page states its assumptions and limits. If you find an error, please open an issue.
