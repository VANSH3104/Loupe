# Prompt templates

Fill every [bracket] with concrete detail. Write it out in full: colors, materials, hair and outfit. The more specific the sheet, the more stable the video. Never leave a bracket in the final prompt.

---

## A. The user as a cartoon, from their photo
**GPT Image 2.5 Flare · 3:4 · attach their photo with +**

```
Turn the person in the attached photo into an original 3D animated movie character, shown full body. Keep his identity recognizable: the same face shape, [skin tone], [eye color] eyes, [eyebrows], [facial hair], and [hair: color, texture, length, shape]. [Glasses or accessories, described precisely.]

Style: 3D animated feature film look, slightly stylized proportions (a bit larger head and eyes), soft subsurface skin, finely detailed hair, a friendly, confident half-smile.

Outfit: [top], [bottom] and [shoes]. No logos or text anywhere on the clothes.

Pose and framing: he stands relaxed, facing the camera, arms at his sides, centered, the whole body visible from the top of his hair to his shoes.

Background: plain light-grey studio background, soft even studio lighting, a gentle shadow under his feet. Sharp focus, high detail.
```

## B. Character sheet from that cartoon
**GPT Image 2.5 Sunburst · 16:9 · attach the result of A**

```
Using the attached image as the only reference, create a clean character sheet of this exact same 3D animated character in three panels side by side, left to right:
Panel 1: head-and-shoulders close-up, facing the camera, friendly half-smile.
Panel 2: full body, front view, relaxed standing pose.
Panel 3: full body, side view facing right, same pose and scale as panel 2.

Keep everything identical in all three panels: the face, skin tone, [hair], [glasses/accessories], [facial hair], [each piece of clothing]. Same 3D animated movie style and the same proportions in every panel.

Plain light-grey background, soft even studio lighting, a thin gap between the panels. No text, labels, numbers or logos.
```

## C. Invented character sheet, from text
**GPT Image 2.5 Flare · 16:9 · no attachment**

```
A character sheet of an original 3D animated movie character: [name], [age and role in one phrase]. [Face: shape, skin, eyes, eyebrows, distinctive marks]. [Hair, plus one memorable detail, like a pencil in the bun or purple hair ties]. She wears [every piece of clothing with its color and material], [shoes]. [One prop or detail that tells their story.]

Style: 3D animated feature film look, stylized proportions, big expressive eyes, soft subsurface skin, [personality in 2–3 words].

Three panels side by side, left to right:
Panel 1: head-and-shoulders close-up facing the camera, [expression that fits their arc].
Panel 2: full body, front view, [simple pose].
Panel 3: full body, side view facing right, same pose and scale as panel 2.

Identical design in every panel. Plain light-grey background, soft even studio lighting, thin gaps between the panels. No text, labels or logos.
```

Give every character one distinctive silhouette detail (hair puffs, a pencil in the bun, a wheelchair, a red cap) and colors that differ from the others.

## D. An object that comes alive, "then and now" sheet
**GPT Image 2.5 Flare · 16:9 · no attachment (optionally attach the characters it must resemble)**

```
An original reference sheet in three panels side by side, left to right:

Panel 1: [the flat object as it really looks: a child's crayon drawing on crumpled paper / a faded 1970s photo with a white border], showing [exactly what's on it, every color and detail]. No words or letters.

Panel 2: the same [subject] as a 3D animated movie character, front view. Keep the design exactly: [list the key features from panel 1]. [Texture that links it to the original, e.g. a soft wax-crayon texture.]

Panel 3: the same 3D [subject], side view facing right, [an action pose].

Plain light-grey background behind panels 2 and 3, soft even studio lighting, thin gaps between the panels. 3D animated feature film look. No text, labels, numbers or logos.
```

## E. A place from text
**GPT Image 2.5 Flare · 16:9 · no attachment**

```
A wide establishing shot, 3D animated movie style, of [the place] in [time of day]. The camera is at eye level [position], looking toward [direction].

On the left: [...]. In the middle: [...]. On the right: [...]. At the back: [doors and windows, with their starting state, e.g. "the door is fully closed"]. Outside the window: [what we see].

[Light sources: lamps, sun, screens.] [Floor, materials, small details.] No people.

Rich, warm global illumination, soft shadows, cinematic color. No readable text, no signs and no logos anywhere.
```

Keep the weather out of the place picture when a one-line switch (SEASON) will change it in the video.

## F. A real place from photos, environment sheet
**GPT Image 2.5 Sunburst · 16:9 · attach 2+ photos of the same room**

```
Using the [two] attached photos of the same real room as the reference, recreate this exact [room] as a 3D animated movie set [at night / in the morning]. Show it as an environment sheet with three panels side by side, left to right:
Panel 1: wide view [from where], like the first photo: [what's where].
Panel 2: the reverse angle, like the second photo: [what's where].
Panel 3: close-up of [the most important spot, e.g. the desk]: [every object on it].

Keep the real layout, furniture and colors from the photos: [list everything visible, with colors and materials].

[Lighting for the story's time of day.]

Style: 3D animated feature film look, slightly stylized, softly rounded shapes and materials, rich global illumination, soft shadows, cinematic color. No people.

Remove every logo and brand mark and all readable text, including on [posters, devices, screens]; screens show only a soft abstract glow. Thin gaps between the panels, no labels or numbers.
```

Look at the photos yourself and list what's really there. Name the logos and text you see so the prompt removes them.

---

## G. The video, Seedance 2.5 (ONE prompt, ONE clip)
**Video → Create video → Seedance 2.5 · 15s or 30s · 16:9 · Audio on · 480p test, then 720p/1080p**

```
3D animated feature film, 16:9, [15/30] seconds. Stylized proportions, big expressive eyes, soft subsurface skin, [warm golden / moody blue] cinematic lighting, shallow depth of field. [Emotional direction, e.g. "Tender and emotional, ending warm and joyful"]: a new shot every 2 to 3 seconds.

CAST AND PLACES
[Name] = @[Name]. [Who they are in one phrase]. Keep [face + 3–4 key visual details + outfit] exactly as in [his/her] reference[ in every shot]. Voice: [age, tone].
[Name] = @[Name]. ...
The [place] = @[Place]. Keep [4–5 key features] exactly as in its reference. [Starting states: "The front door begins fully closed."]
[Extra person described in text only: "The bully: a boy about 9 in a plain red cap with no logo and a green hoodie. Voice: smug 9-year-old boy."]

[Optional switch line: SEASON: rainy autumn. Grey rain runs down the windows.]

SHOTS
0-4s: [Time of day], [place]. [Camera move + shot size]. [Action]. [Name], [how they say it]: "[line]"
4-7s: ...
[...one line per shot until the end...]

SOUND
[Sounds for 0-Xs]; [sounds for X-Ys]; ... Only [names] speak, exactly the lines written above. No background music. [Or: the waltz only plays from the TV inside the scene.]

RULES
No subtitles, no captions, no on-screen text, no readable signs, and no logos or brand names anywhere. [Everyone's outfit stays the same in every shot.] [Physical rules, e.g. "Grandpa stays in his wheelchair the whole time."]
```

### Video tips
- Each @tag appears only once (in CAST AND PLACES). The user then types @ and picks the picture for each tag. Everything else uses the plain name.
- Screens inside the story (monitors, TVs, projector screens) can show the story's own footage: "on the monitor, the flat drawing turns into the 3D dragon".
- Describe the camera ("slow push-in", "close-up", "medium two-shot") and give every line a delivery ("quietly, her voice cracking").
- 15s: 5–6 shots. 30s: 8–10 shots.
- A one-line switch (season, time of day, place) gives the user a cheap second version without rewriting anything.
