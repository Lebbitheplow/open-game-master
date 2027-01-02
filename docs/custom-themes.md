# Make art for your own theme

Open a workshop, choose **Themes**, then **New theme**. Start from any built-in theme, change its two colours, its pictures, or both, and save. The theme panel then offers it for your own screen, or for the whole table if you run one. A table takes its own copy, so it keeps its look if you edit or delete the theme later. Pick the theme again to bring the table up to date. A theme lives on the server it was made on: in the apps, entering another server puts your screen back to the campaign's theme.

A theme uses three pictures: a surface, a frame and a scene. Corner pieces and daytime versions are under **More pictures**. Anything you leave out keeps the picture from the theme you started with.

Use any image generator, or paint your own. Copy a prompt below and replace the parts in [brackets].

## At a glance

| Picture | Shape | Good size | Background | Where it shows |
| --- | --- | --- | --- | --- |
| Surface | Square | 1024 x 1024 | Filled edge to edge | Behind panels, buttons and the page |
| Frame | Square | 1024 x 1024 or larger | Flat green, or transparent | Around the table, the lobby and the big map |
| Scene | Wide, anywhere from 3:2 to 3:1 | 1280 wide or more | Filled edge to edge | Behind the lobby and the table when a campaign has no art of its own |
| Corner (optional) | Square | 1024 x 1024 | Flat green, or transparent | Over all four corners unless you add a bottom piece |
| Bottom corner (optional) | Square | 1024 x 1024 | Flat green, or transparent | Over the two bottom corners |

PNG, JPEG and WebP all work. JPEG is fine with a flat green background. It cannot store a transparent one, so use PNG or WebP for that.

## Rules for every picture

- No words, letters, numbers, logos or watermarks.
- Seen straight on, with no tilt or perspective. The scene is the exception.
- Describe your own idea. Naming a film, game or artist tends to give you a copy of their work.

## If your generator cannot make a transparent background

Most cannot. Ask for a perfectly flat pure green background, `#00FF00`, and the editor removes it.

If your art has green in it, ask for flat magenta, `#FF00FF`, instead. Do not use the background colour anywhere in the art itself.

A grey and white checkerboard is not transparency. It is a painted pattern, and you will need to make the picture again.

## Surface

This sits under text, so calm is better than impressive.

- Low contrast, evenly lit, with a small pattern.
- No objects, borders, large cracks or bright spots.
- Dark for a night theme, pale for a day theme.

```text
A square, edge-to-edge close-up of [material, such as dark oiled walnut]. Flat, front-facing, no perspective. A small, even pattern with very low contrast, evenly lit from corner to corner, so text can be read on top of it. Hand-painted game interface material, not a photo. Colours: [two or three muted colours]. Seamless repeating tile in both directions. No objects, no border, no frame, no large cracks, no stains, no bright highlights, no shadows, no vignette. No words, letters, numbers, symbols, logos or watermark.
```

## Frame

The frame is cut into corners and rails. Corners stay as painted. The middle of each rail repeats to fit any screen.

- Keep each rail within the outer 12 percent of the picture.
- Keep each corner within the outer 18 percent. Nothing may reach past 22 percent.
- Keep the middle of each rail simple, so the repeat does not show.
- Leave the whole centre empty.
- Use big, clear shapes. On a phone the rail is only 12 pixels wide.

```text
One square image of an empty picture frame for a game interface, seen straight on, no perspective. Four straight, narrow rails made of [material, such as blackened iron with copper rivets]. At each of the four corners, [corner detail, such as a round copper boss]. The four corners match, and the frame is symmetric left to right and top to bottom. Each rail stays within the outer 12 percent of the image. Each corner stays within the outer 18 percent. The middle of every rail is plain and continuous so it can repeat. The frame nearly fills the canvas. Hand-painted realistic game art with clear, bold shapes and soft highlights. The large centre and everything outside the frame is perfectly flat, uniform pure green #00FF00, with no texture, no shadow and no gradient. No green in the frame itself. Nothing crosses into the centre. No words, letters, numbers, symbols, logos or watermark.
```

## Scene

This is cropped to a shallow strip on some screens and a tall one on others.

- Put the main subject in the middle band, right of centre.
- Keep the left third calm, because titles sit there.
- Leave people out. Your party has not arrived yet.

```text
A wide 3:1 landscape banner painting of [place, such as a lighthouse library on a storm-bound cliff] at [time of day]. The main subject sits right of centre in the middle band of the image, so it survives being cropped to a shallow strip. The left third is calm and open. Hand-painted fantasy game environment art with depth and atmosphere. Colours: [two or three colours that match the frame]. The picture fills the canvas edge to edge. No people, no creatures, no silhouettes, no picture frame. No words, letters, numbers, signs, logos or watermark.
```

If your generator does not offer 3:1, use the widest shape it has and keep the rest of the prompt.

## Corner piece (optional)

Skip this if your frame already has corners you like.

Paint the top left corner only. By default the app mirrors it into the other three. A round boss or knot looks right either way up.

- An L shape, with arms along the top and left edges only.
- Each arm stays within the outer 18 percent.
- The joint stays within the top left 35 percent.
- The rest is empty. The lower right 40 percent must be completely clear.

```text
One square image of a single L-shaped corner fitting for a game interface, seen straight on, no perspective. It is the TOP LEFT corner: one arm runs along the top edge and one along the left edge, and there is no right or bottom side. Made of [the same material as the frame]. At the joint, [a round detail, such as a copper compass rose]. Each arm stays within the outer 18 percent of the image. The joint stays within the top left 35 percent. The design is symmetric across the diagonal, so it reads the same when flipped. Hand-painted realistic game art with bold shapes. Everything else is perfectly flat, uniform pure green #00FF00, with no texture, no shadow and no gradient. No green in the fitting itself. No words, letters, numbers, symbols, logos or watermark.
```

## Bottom corner piece (optional)

For a lantern that should stand upright, or a different design below, open **More pictures** and upload the bottom left piece. The app mirrors it left to right. Leave the top right clear for text. **Mirror the top** removes the separate bottom piece. **Back to the original** undoes your change to that slot.

```text
One square image of a single L-shaped fitting for the BOTTOM LEFT corner of a game interface, seen straight on. One arm runs right along the bottom edge and one runs up the left edge. At the joint, [an upright detail, such as a standing lantern]. Match [the material of the frame]. Each arm stays within the outer 18 percent. Keep the joint within the bottom left 35 percent. Leave the top right empty. Hand-painted game art with bold shapes. Everything else is flat pure green #00FF00, with no shadow or gradient. No green in the fitting. No words, letters, numbers, logos or watermark.
```

## Day and night

One set of pictures works for both. If a dark surface looks wrong by day, add a pale surface first. It makes the biggest difference.

For a matching day scene, attach your night scene and ask for the same place in daylight.

## Before you upload

- Make the frame first, then attach it when you ask for the others. They will match better.
- Shrink the frame to the size of a postage stamp. If you cannot tell what it is made of, ask for bigger shapes.
- Look for stray letters in the corners. Generators often add them.

## If the editor refuses a picture

| Message is about | Ask your generator to |
| --- | --- |
| The centre is not empty | Make the rails narrower and leave the centre flat green |
| The background could not be removed | Use one flat, pure colour with no shadow or gradient |
| The corner fills too much | Leave the opposite corner empty, at the top right for a bottom piece or the bottom right for a top piece |
| The frame is missing a side | Ask for a complete frame with all four sides. A corner piece goes under **More pictures** |
| The frame is not square | Ask for a square picture with the frame nearly filling it |
| The surface or scene has see-through parts | Ask for a picture that fills the canvas edge to edge |
