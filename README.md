# MetroWave website

The MetroWave website is published at [metrowave-app.github.io](https://metrowave-app.github.io/). GitHub Pages serves the root of the `main` branch. The site uses plain HTML, CSS and JavaScript and can be previewed by opening `index.html`.

The Android and iOS download links in `index.html` point to assets in the [MetroWave release repository](https://github.com/metrowave-app/metrowave/releases). Update both links when promoting a new beta on the website.

The MetroWave team supplied the logo. Interface icons come from [Lucide](https://lucide.dev/icons/). The SoundCloud, Spotify, YouTube Music, Android and Apple marks come from [Simple Icons 16.38.1](https://github.com/simple-icons/simple-icons/tree/16.38.1). The icon and font license notices are included under `assets/`.

## Web app

`pwa/` holds a copy of [MetroWave PWA](https://github.com/metrowave-app/PWA), served at `/pwa/`. GitHub Pages cannot run its `_worker.js`, so set the address of a Cloudflare Pages deployment of that repository in `pwa/js/config.js`.
