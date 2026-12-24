# The 2D drawing kit

Flat paper people, pinned at the joints, drawn with Cairo. No browser, no GPU and no AI: a plan goes in and frames come out, about 65 a second.

`setup.sh` makes its own Python in `.venv` the first time a 2D animation is asked for (about 80 MB). It needs `brew install cairo pkgconf`.

| File | What it does |
| --- | --- |
| `engine.py` | The people, their poses and faces, and the things they hold |
| `places.py` | The backgrounds |
| `words.py` | Lettering, with Khmer joined correctly |
| `beasts.py` | The animals: their heads, tails, fur and markings, on the bones of the people. The list is repeated in `server/cutoutLook.ts` |
| `plan.py` | Lays a plan over the timings of the voice |
| `film.py` | Draws: `frames`, `still --at SECONDS`, `person --look FILE` |
| `sound.py` | Music and effects, from the cartoon kit's own sounds |

Before a film is drawn, `film.py sheets` makes two small pictures of every scene, and `lookOver` in `server/cutout.ts` has Claude hold them against the script and correct the plan.

The plan is written by `server/cutoutPlan.ts`, which also holds the list of every place, pose, sign and thing. **Add one there and here together**: `server/cutout.test.ts` draws each of them in both shapes.

    .venv/bin/python film.py still --plan plan.json --timing phrases.json --out still.jpg --at 4

The people and the way they move started as the MIT-licensed "growkaz-cutout-tales" skill. See `LICENSE.upstream`.
