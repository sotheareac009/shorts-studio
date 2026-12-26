# The 3D explainer kit

Two looks for one kind of film: something explained by showing it in 3D, narrated, 15 to 90 seconds.

- `toon/` — bright cartoon: flat colours, black ink lines, in whatever place the idea belongs to. For everyday problems and their fix.
- `inside/` — dark studio, metal and light. For going inside a thing, from big to small.
- `common/` — the page (`main.ts`), time and cameras (`time.ts`), what a film is made of (`film.ts`), shapes to build with.
- `story/` — people who act: walk, talk, laugh, fall, hold things, for the 3D cartoon page (`server/cartoon3d.ts`). It uses the places of `toon/`
  but has a `look.ts` of its own: real light, soft shadows, no ink. `portrait.ts`
  draws one character for the list and is not part of a film.
- `tools/setup.sh toon|inside|story <folder>` — starts a project. The renderer, mixer, encoder and packages are the cartoon kit's.

In a project, `web/story.ts` is the film and is the one file to replace; `audio/audio.py` holds its sounds.
The engine drives this from `server/explain3d.ts`. All of it was written for this app, except `toon/ink.ts`, which is the
cartoon kit's ink pass (MIT, see `LICENSE.upstream` there), and the typeface (Kantumruy Pro, OFL).
