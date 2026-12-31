# Art brief: the tour guide's mark

The brief that produced `GuideMark` in `panel.tsx` (its motion is in the same file, classes `.tgm…`).

```
Subject:     A compass: the guide points the way through a tour that was written beforehand.
             One concept. No face, no speech bubble, no sparkle: those belong to the AI chat assistant.
Style:       Flat vector: a dark green disc with a soft radial light from the upper left, an amber ring,
             four short tick marks, a two-part needle.
Palette:     disc #1A7A52 to #0B5134 to #06301F, ring #F5B800, needle #FFC81F (leading half) and
             #FFFFFF at 92% (trailing half), ticks #FFFFFF at 55%, hub #0B5134
Background:  transparent; it always stands on the guide's own dark green (its header, its chip and its
             button in the top bar), which is the same in the light and the dark theme
Output:      inline SVG (React component), viewBox 48 x 48
Size:        34 px (the card's header), 36 px (the folded chip), 26 px (its button in the top bar)
Variants:    1, shown rendered on both themes beside the assistant's mark
```

## Motion

- The needle turns into place (0.9 s) each time a step opens.
- While the step waits, the needle sways a little every 6 s, and an amber halo breathes out every 3 s.
- `prefers-reduced-motion: reduce` stops all of it.

## How it was made and chosen

- Drawn by hand as SVG, for the same reason as the assistant's mark (`components/assistant/mark.brief.md`).
- Shown rendered with the name "Tour guide" / «مرشد الجولة» on 31 December 2026, in the same preview as the
  assistant's three shapes. The ask was to keep the scenario's guide and the AI chat assistant apart.
