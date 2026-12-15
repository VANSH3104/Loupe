# Licences

## Ours
The skill (SKILL.md, tools/, templates/, engine/documentary.js, engine/launch.js, engine/kit.js, engine/depth.js, engine/figures.js, the examples' code): use it and change it for your own films and for client work.

## Shipped with the skill
| what | where | licence |
|---|---|---|
| Fonts: Cormorant Garamond, EB Garamond, Courier Prime, UnifrakturMaguntia, IBM Plex Mono, Old Standard TT, Montserrat | `engine/fonts/` | SIL Open Font License 1.1 (texts in `engine/fonts/`) |
| The Road West's map and Interstate data | `films/the-road-west/_world/world.json` | Natural Earth, public domain |
| The Road West's photographs | `films/the-road-west/assets/` | public domain, except the Daimler truck: Tekniska museet, CC BY 2.0 (credit it). Each one's source is in `films/the-road-west/SOURCES.md` |
| The First Flight's photograph | `films/first-flight/assets/` | Library of Congress, LCCN 2016888583, public domain |
| Endurance's photographs | `films/endurance/assets/` | Frank Hurley, 1915–1916, public domain (sources in `films/endurance/assets/SOURCES.md`); the pages are typeset from *South* (1919), public domain |
| Indianapolis's photographs | `films/indianapolis/assets/` | U.S. Navy / National Archives, public domain (sources in `films/indianapolis/assets/SOURCES.md`); the act of Congress is typeset from U.S. law, public domain |
| Indianapolis's footage (frame sheets `clip_*.jpg`) | `films/indianapolis/assets/` | PBY: U.S. Navy film "Story of the Black Cats" (1945), public domain · oceanic whitetip: Cvf-ps, Wikimedia Commons, CC BY 3.0 (credit "Cvf-ps") · two shark clips: Pexels videos 7997336 and 10351889, Pexels licence (free, commercial use; don't resell the clips on their own) |
| Indianapolis's narration | `films/indianapolis/audio/vo/` | made on a computer with Kokoro v1.0 (Apache 2.0) |
| Endurance's narration | `films/endurance/audio/vo/` | made on a computer with Kokoro v1.0 (Apache 2.0) |
| The First Flight's narration | `films/first-flight/audio/vo/` | made on a computer with Kokoro v1.0 (Apache 2.0) |

## Downloaded by setup.sh, not shipped
| what | licence |
|---|---|
| HyperFrames CLI (renders the page frame by frame in headless Chrome) | Apache 2.0 |
| Three.js r181 | MIT |
| GSAP 3.14 | GSAP's standard licence: free, commercial use included |
| puppeteer-core | Apache 2.0 |
| numpy, Pillow, onnxruntime, kokoro-onnx, soundfile | BSD, MIT-CMU, MIT, MIT, BSD |
| Kokoro v1.0 (the voice model, `--voice`) | Apache 2.0 |
| wav2vec2-base-960h, quantized ONNX export (the word clock, `--align`) | Apache 2.0 (Facebook AI; export by Xenova on Hugging Face) |
| Chrome for rendering (`hyperframes browser ensure`) | Google's terms |
| Natural Earth map data (`tools/world.py`) | public domain |

## Not shipped
- **Photographs and documents for your story.** You bring them: ARCHIVES.md in the pack lists the free archives and how to read a rights statement.
- **Music.** `tools/sound.py --music` takes a track you have the licence for; without it the film gets a synthesized drone.
- **The Road West's narration.** It was made with ElevenLabs on a free plan (non-commercial, credit "elevenlabs.io"), so the audio is left out. `films/the-road-west/audio/vo/README.md` says how to voice a film on your own computer instead.
