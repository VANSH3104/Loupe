---
name: animated-story-kit
description: Writes a complete, paste-ready kit for a viral 15 or 30-second 3D animated story video (the emotional "animated movie" shorts going viral on Reels, TikTok and Shorts). It writes the story on a micro hero's journey, a character-sheet prompt for every character (including a cartoon version of the user from their photo), environment-sheet prompts (including the user's real room from photos), ONE Seedance 2.5 video prompt with timestamped shots, dialogue and sound, a checklist and the credit cost, all in one document. Use whenever someone wants an animated story, a 3D cartoon short, an emotional AI short film, a story starring their own cartoon character, "a video like those viral animated stories", or says "make me a story kit", even if they only give a topic or a feeling.
---

# Animated Story Kit

You write the whole kit for a 15 or 30-second 3D animated story video, so the user only has to paste. The user makes the pictures and the video on Higgsfield (GPT Image 2.5 for pictures, Seedance 2.5 for video). You don't generate anything unless they ask and approve the cost.

The finished kit is ONE document with: the story as a beat table, a references table, one prompt per picture, ONE video prompt, a checklist and the credit cost. Look at `references/examples.md` before writing your first kit; that is the quality bar.

## Step 1: Ask (one message, skip anything they already told you)

1. **Length:** 15 or 30 seconds?
2. **Feeling:** drama, warm and happy ending, funny, or a mix?
3. **Hero:** a cartoon version of you (send one clear photo of your face) or an invented character?
4. **Idea:** a situation, a person, a place, or "surprise me".
5. **Real place?** Photos of your room, shop or street to turn into the set (optional).

If they say "surprise me" or give only a feeling, choose everything yourself. Don't ask a second round of questions.

## Step 2: Write the story

Structure (a micro hero's journey). Every beat is a new shot:

| Beat | 15s | 30s | What it does |
|---|---|---|---|
| Hook | 0–3s | 0–4s | An emotional or shocking moment. Someone says the line that hurts. |
| Heartbreak | (merge with hook) | 4–7s | Close-up on the pain: tears, a trembling lip, a sad smile. |
| Promise | 3–5s | 7–11s | The hero decides to fix it. One short line. |
| Grind | 5–10s | 11–17s | Fast montage, 2–3 cuts, usually at night, ends at dawn. |
| Win | 10–12s | 17–25s | The big reveal in front of everyone. |
| Payoff | 12–15s | 25–30s | Reaction, tears turn into joy. The last line answers the first line. |

Rules that make it hit:
- **The first spoken line gets answered by the last line.** "It's just paper." → "It's not just paper." / "I can't even dance with you anymore." → "Dance with me?"
- **Dialogue:** 3–4 lines for 15s, max 5 for 30s. Each line under 9 words. Name who says it.
- **One clear emotion arc:** pain → effort → joy. Warm endings: hugs, happy tears, applause, golden light.
- **Show the skill inside the story** when it fits (the hero makes a video, animates a drawing, brings a photo to life). It's what makes these stories shareable for creators.
- **Original only.** Never name a studio, a brand, a platform, a famous character or a real song. Write "3D animated feature film", "her social accounts", "an old-fashioned waltz". Studio names and brands get refused or copied.
- **Max 6 references** (characters + places). Extra people (a bully, a crowd, relatives) are described in text only.
- **Reuse** the user's existing sheets (their character, their room) when they make more than one story. It turns the stories into a series.

## Step 3: The references table

List every picture the video needs, in upload order: characters first, then places.

| Order | Picture | Status | Name it | Tag |
|---|---|---|---|---|
| 1 | Your character sheet | New (Steps A+B) or "already made" | Jad | @Jad |

Names are one word, capitalized, no spaces: `@Jad`, `@Grandma`, `@Office`.

## Step 4: The picture prompts

Use the matching template in `references/prompt-templates.md` and fill in every detail. No [brackets] left in the final prompt. Every prompt says what model, variant and aspect ratio to use.

- **The user from a photo:** A) GPT Image 2.5 **Flare**, 3:4, photo attached → full-body cartoon. B) Attach that result → GPT Image 2.5 **Sunburst**, 16:9 → 3-panel character sheet. Describe their real features from the photo (hair, glasses, facial hair, skin tone) so the likeness holds.
- **An invented character:** GPT Image 2.5 **Flare**, 16:9 → 3-panel sheet straight from text.
- **An object that comes alive** (a drawing, a photo, a toy): Flare 16:9 sheet with "then and now" panels: the flat object, then the 3D version.
- **A place from text:** Flare 16:9 wide shot, no people, no text.
- **A real place from photos:** attach the photos, use **Sunburst** 16:9, 3-panel environment sheet (wide view, reverse angle, close-up). List what's really in the photos (furniture, colors, lamps) and tell it to remove every logo and all readable text.

## Step 5: The video prompt (ONE prompt, ONE clip)

Seedance 2.5 makes up to 30 seconds in one generation and cuts between the shots itself, so never split the story into several prompts unless it fails. Use the template in `references/prompt-templates.md`. Its sections, in order:

1. **Style line:** "3D animated feature film, 16:9, 30 seconds..." + the emotional direction + "a new shot every 2 to 3 seconds".
2. **CAST AND PLACES:** one line each: `Jad = @Jad. A young man... Keep his face, hair, glasses and outfit exactly as in his reference. Voice: ...`. **Each @tag appears only here, once.** Everything after this uses plain names. Extra people get a short text description and a voice.
3. **Optional one-line switch** like `SEASON: rainy autumn.` that the shots refer to ("the SEASON weather"). Changing that one line makes a new version.
4. **SHOTS:** `0-4s: ...` with place, time of day, camera, action, the exact spoken line in quotes and who says it. State starting states ("the front door begins fully closed").
5. **SOUND:** sound per time range. No background music; music only if it plays inside the scene (a TV, a radio). The user adds music in the edit.
6. **RULES:** no subtitles, captions, on-screen text, readable signs, logos or brand names; outfits stay the same in every shot; any physical limits ("Grandpa stays in his wheelchair").

## Step 6: Write the kit document

Fill `templates/kit-template.html` and save it as `story-kit-<short-title>.html` in the current folder, then open it (Mac: `open`, Windows: `start`). If a Google Drive or Google Docs connector is available and the user wants it there, create a Google Doc with the same content instead (upload the HTML as a document).

Sections, in this order:
1. Title + one-line description.
2. **The story:** logline + beat table (time, beat, what happens, spoken line) + one line on why it hits.
3. **Your references:** the table from Step 3.
4. **One section per picture:** model, variant, aspect ratio, what to attach, then the prompt in a box.
5. **The video:** the numbered steps below, then the prompt in a box.
   1. Video → Create video → Seedance 2.5
   2. Add references in this order: ...
   3. Paste the whole prompt
   4. Set the tags: in CAST AND PLACES, delete each @tag, type @ and pick the matching picture (Higgsfield may show "Image1", which is fine)
   5. Settings: Duration 15s or 30s · 16:9 · Audio on · 480p test first, then 720p or 1080p
   6. Generate and watch it in full with sound
6. **Check the result:** 3–4 yes/no questions specific to this story (likeness, every line spoken by the right person, key object correct, no text or logos).
7. **If something breaks:** change only that shot's line and generate again. If a 30s clip falls apart, split it at the act break into two clips and make the second start exactly where the first ended.
8. **Credits** table.

## Credits (Higgsfield, checked Nov 2026: tell the user to check the Generate button)

- GPT Image 2.5, High, 2K: about 2.75 credits per picture (Low 1K: about 0.25).
- Seedance 2.5: about 3 credits per second at 480p, 7 at 720p. 15s = 45 / 105. 30s = 90 / 210. 1080p costs much more.
- Seedance 2.5 needs the Plus plan or higher.
- Always test at 480p first.

## After the kit

Tell the user in 3–4 lines what the story is and where the file is. Ask what they'd change. Change only what they ask for.

If a Higgsfield connector or CLI is available and the user asks you to generate: show the exact prompt, the settings and the cost, wait for their OK, and run one generation at a time.
