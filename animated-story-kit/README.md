# Animated Story Kit

Claude writes the whole kit for a viral 15 or 30-second 3D animated story video, the emotional "animated movie" shorts going viral on Reels, TikTok and Shorts. You only paste.

You say something like "make me a 30 second story, warm happy ending, starring me" (attach a photo of your face) or just "surprise me". You get one document with:

- the story, beat by beat, with the dialogue (the first line gets answered by the last one)
- a prompt for every character sheet, including a cartoon version of you made from your photo
- a prompt for every place, including your real room made from 2 photos
- ONE video prompt for Seedance 2.5 with every shot, line, voice and sound
- the exact settings, a checklist and the credit cost

You make the pictures and the video on Higgsfield: GPT Image 2.5 for the pictures, Seedance 2.5 for the video. Seedance 2.5 needs the Plus plan.

## Install

**Claude Code (or OpenCode):** paste `INSTALL PROMPT` into it. It finds the zip and installs the skill in `~/.claude/skills/animated-story-kit/`. No extra tools needed.

**Claude app (claude.ai, desktop):** Settings → Capabilities → Skills → upload `animated-story-kit.zip`. If you don't see Skills there, use Claude Code.

## Use

1. Start a new session.
2. Say: `make me a 30 second animated story, emotional with a warm happy ending, starring me`, attach a clear photo of your face (and 2 photos of your room if you want it in the story). Or just: `make me a story kit, surprise me`.
3. Open the document it makes and go top to bottom: pictures first, then the video.
4. Test the video at 480p, then make the final at 720p or 1080p.

## What's inside

- `SKILL.md`: the instructions Claude follows.
- `references/prompt-templates.md`: the templates for every kind of picture and for the video.
- `references/examples.md`: three finished kits (15s and 30s) as the quality bar.
- `templates/kit-template.html`: the document it fills in, with copy buttons.

## Honest limits

- The skill writes; it doesn't make pictures or videos by itself. You paste into Higgsfield (if you have the Higgsfield connector, it can generate after showing you the cost).
- Credits (Nov 2026): about 2.75 per picture at High 2K; Seedance 2.5 about 45 (15s) or 90 (30s) at 480p, 105 or 210 at 720p. Prices change, so check the Generate button.
- Sometimes a shot comes out wrong. Change only that shot's line and generate again.
