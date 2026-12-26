---
name: Utter
description: Speech on your own computer, where the voice sets the type.
colors:
  amelia-ground: "#F2553D"
  amelia-ink: "#2A0705"
  own-ground: "#FFFFFF"
  own-ink: "#17191A"
typography:
  display:
    fontFamily: "Flex, system-ui, sans-serif"
    fontSize: "28px to 10vw, fitted to the text"
    fontWeight: 500
    lineHeight: 1.1
  title:
    fontFamily: "Flex, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 800
    fontVariation: "'wdth' 112"
  body:
    fontFamily: "Flex, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 500
    lineHeight: 1.35
rounded:
  control: "0.5rem"
  menu: "0.75rem"
spacing:
  edge: "clamp(1rem, 2.6vw, 2.75rem)"
components:
  button-main:
    backgroundColor: "{colors.amelia-ink}"
    textColor: "{colors.amelia-ground}"
    rounded: "{rounded.control}"
    padding: "0.5rem 1.5rem"
    height: "3.25rem"
  button-quiet:
    textColor: "{colors.amelia-ink}"
    rounded: "{rounded.control}"
    padding: "0.5rem 0.9rem"
    height: "2.75rem"
  save-menu:
    backgroundColor: "{colors.amelia-ink}"
    textColor: "{colors.amelia-ground}"
    rounded: "{rounded.menu}"
    padding: "0.35rem"
---

# Design System: Utter

Origin: built with the Taste skill (`design-taste-frontend` 2.6) on 2026-12-26, from its "spotlight" layout for tools.
This file records the shipped page.

## Overview

**Creative North Star: "The voice sets the type"**

You write straight onto a wall of colour. When a voice speaks, the same words are set again from what was heard: a word
that took longer is wider, a louder letter is heavier, a higher letter stands higher. The page is a record of a delivery,
so two takes of one sentence look different, and nothing on it is there for decoration.

The tool around the words stays small and quiet: a name, a few plain words to press, one filled button, and the whole
delivery drawn as a single stroke at the bottom.

**Key Characteristics:**

- One ground and one ink fill the window, and both belong to the voice.
- The text is the editor, the player and the picture.
- One family, moved along its weight and width axes by measured sound.
- Flat: no shadows, borders between parts, cards or icons beyond the take arrows.

## Colors

Pigment-like pairs, one for each voice. Every pair is at least 4.5:1, and languages keep to a colour family: reds for
English, pinks for French, blues for German, yellows and oranges for Spanish, teals for Portuguese, greens for Italian,
limes for Korean, clay for Chinese, near-greys for Japanese. `web/voices.js` holds all 22 pairs and is their only source.

### Primary

- **Amelia's ground and ink**: the opening page. Each other voice replaces both at once.

### Neutral

- **White and near-black**: adding your own voice. Learned voices use white, sage, steel or slate.

### Named Rules

**The Two Colour Rule.** A band uses its voice's ground and ink and nothing else. A tint of the two may sit behind very large
words only: behind small text it falls below 4.5:1 for ten voices.

**The Earned Colour Rule.** A colour means a voice. A new control, state or message never brings a hue of its own.

## Typography

**Font:** Google Sans Flex (`Flex` in the CSS), one Latin file with weight 100 to 1000 and width 25 to 151 percent. Other
scripts use the system font, and their signs are widened as drawn because those fonts have no width axis.

### Hierarchy

- **Display**: the text. Its size is the largest that fits the room; weight 500 and normal width while writing.
- **Title**: the voice's name in a band and the title of a dialog.
- **Body**: every control and message, never below 1rem except the file types in the save menu.

### Named Rules

**The Measured Rule.** Width comes from a word's length in time, weight from loudness, height from pitch. No other cause may
move those three. The voice list widens all names by one equal factor. Help sets the words wide, thick and raised
as the key to the rest.

**The Fixed Line Rule.** Lines break where the plain text breaks. A word that needs room takes it from its neighbours in the
line, so nothing jumps while it is being read.

## Layout

Bands are stacked, one for each voice, and share the height of the window; a long text scrolls. The dock at the bottom
stays in view and takes the colours of the voice that is speaking. Below 640px the band's actions get their own row and the
time sits above the buttons. With very large text on a small screen the dock scrolls with the page.

The voice list is one band per voice across the full window. The band under the pointer or focus opens to four shares.

## Elevation & Depth

Flat. Depth is only order: the dock over the text, and Save and Help in reversed colours over both. A 4px ring of the ground
keeps their edge clear where they cover large words in the same ink.

## Shapes

Square bands from edge to edge. Controls have gently rounded corners and show them only when pressed, hovered or focused.

## Components

### Buttons

- **Main:** ink filled, ground lettering. One in view: Speak, Record, Keep this voice. It swells by 3px on hover.
- **Quiet:** words only. Hover draws a 2px ink line inside the edge; pressing swaps ground and ink.
- **Focus:** a 3px ink outline, 2px away.

### Messages

- **Beside Speak:** one line with the time, the length, or why Save is off. Save stays pressable then, and says the reason.
- **Under the buttons:** what went wrong and what to do, or what was removed with Undo beside it.

### Inputs / Fields

- **The text:** no box; the caret is enough. Placeholder at 72% ink.
- **In the voice dialog:** a 2px ink border on the ground colour.

### The said text (signature)

Words to come are light (weight 300, 72% ink) and already have their final width. Each letter takes its weight, width and
height at the moment it is heard. A word can be pressed to play from there and double-clicked to edit there.

### The stroke (signature)

Thickness is loudness and height is pitch, over time. It is a slider: drag it or use the arrow keys.

### Motion

Letters settle in 0.16 to 0.5s with `cubic-bezier(.2, .8, .2, 1)`. A chosen band grows into the page in 0.42s. With reduced
motion everything goes straight to its result.

## Do's and Don'ts

### Do:

- **Do** let sound cause every change of the type.
- **Do** show what an action costs before it happens: megabytes for a download, "for good" for a deletion.
- **Do** say why a control is off, right beside it.
- **Do** give back what was removed: Undo stays until something is written.
- **Do** say things in short plain sentences, in the words of the person using it.

### Don't:

- **Don't** put a sidebar, a settings rail or a card around the text.
- **Don't** use a colour that belongs to no voice.
- **Don't** let a change of weight or width move a line break.
