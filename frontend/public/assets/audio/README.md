# Sumo Party Audio Assets

By default, Sumo Party synthesizes all original Japanese-inspired background music tracks and cartoon sumo sound effects in real time via the Web Audio API (`public/shared/audio-engine.js`), ensuring zero copyright issues, instant loading, offline PWA playback, and full mobile compatibility.

Optional custom `.ogg` or `.mp3` overrides can be placed here and registered in `SumoAudio.registerCustomAssets({ sfx: {...}, music: {...} })`. Missing or unsupported external files fall back seamlessly to the built-in synthesizer.
