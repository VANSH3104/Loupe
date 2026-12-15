# The Road West's narration is not in this pack

The film's voice was made on ElevenLabs' free plan, which allows non-commercial use with a credit only, so the audio
files are not shared here. Everything else about the film is: the script (`script.json`), the measured word times
(`timing.json`), the picture (`film/film.js`), every moment of the film (`_world/events.json`), its beat table and its
sources.

The Road West is here to read and to borrow from. Its stills (`bash tools/snap.sh the-road-west 12,45,64`) and a
picture-only render work without any voice. Its moments were measured on the original take, so a new voice would not
land on them.

To hear the whole process with a voice, use the other example: `films/first-flight/` was voiced on this computer with
the free local model (`python3 tools/voice.py first-flight --engine kokoro`), measured (`tools/align.py`) and timed
(`tools/events.py`), so every moment follows its narrator. Your own films work the same way.
