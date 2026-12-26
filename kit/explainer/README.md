# The 3D explainer kit

Two looks for one kind of film: something explained by showing it in 3D, narrated, 15 to 90 seconds.

- `toon/` — bright cartoon: flat colours, black ink lines, in whatever place the idea belongs to. For everyday problems and their fix.
- `inside/` — dark studio, metal and light. For going inside a thing, from big to small.
- `common/` — the page (`main.ts`), time and cameras (`time.ts`), what a film is made of (`film.ts`), shapes to build with.
- `tools/setup.sh toon|inside <folder>` — starts a project. The renderer, mixer, encoder and packages are the cartoon kit's.

In a project, `web/story.ts` is the film and is the one file to replace; `audio/audio.py` holds its sounds.
The engine drives this from `server/explain3d.ts`. All of it was written for this app, except `toon/ink.ts`, which is the
cartoon kit's ink pass (MIT, see `LICENSE.upstream` there), and the typeface (Kantumruy Pro, OFL).
