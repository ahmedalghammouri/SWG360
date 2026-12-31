# Art brief: the AI chat assistant's mark

The brief that produced `mark.tsx` (and its motion in `app/globals.css`, classes `.aim…`). Keep it with the
asset: a later change or a new member of the family starts from here.

```
Subject:     A friendly bot's face that is itself a speech bubble: two upright pill eyes, a short antenna
             that ends in a round node. One concept: "the plant answers you in a conversation".
Style:       Flat vector with one soft top-to-bottom gradient on the head and a thin highlight on its upper
             edge. Rounded corners everywhere, no outline, no shadow inside the mark.
Palette:     head #1F8A5C to #0B5134 (brand green), antenna #126C48, node #F5B800 (brand amber), face #FFFFFF.
             Dark theme: head #4CBB8C to #1F8A5C, antenna #3FA679, node #FFC81F.
             Not connected: greys only (#A9B3B0 to #7F8A87 light, #5A6762 to #3D4944 dark), eyes closed.
Background:  transparent
Output:      inline SVG (React component), viewBox 48 x 48; a second drawing of the same shape as a line
             icon on a 24 grid, stroke 2, round caps and joins, currentColor (the menu's icon set's language)
Size:        34 px (its floating button), 30 px (beside an answer), 60 to 64 px (head of its screen); the line icon at 16 to 20 px
Variants:    3 shapes drawn (A bubble with a face, B robot head, C bubble with a spark), each on the light
             and the dark theme beside the real neighbours of the top bar and the menu
```

## Motion

| State | Where | What moves |
|---|---|---|
| `still` | a finished answer | nothing |
| `calm` | its floating button | a blink every 7 s, one signal ring from the node every 10 s |
| `live` | the head of the assistant's screen | a blink every 6 s, a signal ring every 2.8 s, the node glows; the mark floats |
| `busy` | beside an answer being written | the eyes go from side to side, the signal quickens |
| `off` | the assistant is not connected | nothing: grey, eyes closed |
| hover or keyboard focus on its button | its floating button, head of the screen | a small tilt and glad eyes |
| the floating button itself | the foot of the end side of every screen | it rises into place once, floats 4 px up and down every 3.6 s as the guide's chip does, an amber ring leaves its face every 8 s, and pointed at it holds still and opens out to say "Ask the assistant" |

`prefers-reduced-motion: reduce` stops all of it.

## How it was made and chosen

- Drawn by hand as SVG. The project's rule is to generate visual assets with the asset tool first; it could
  not be reached from the session that did this work, so hand drawing was the fallback, and that was said to
  the person who chose.
- The three shapes were shown rendered, on both themes and in a live preview with the motion, on
  31 December 2026. Shape A was chosen.
- The tour guide has its own mark, a compass (`features/demo-guide/guide-mark.brief.md`). The two must stay
  apart: no sparkle, no bubble and no face on the guide; no compass on the assistant.
