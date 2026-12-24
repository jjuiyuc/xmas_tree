# ASCII Christmas Tree 🎄

A 3D Christmas tree animation drawn with colored ASCII characters, made in Python (numpy + pygame). Snow falls → the tree grows → a snowy ground appears → the star pops in → a ribbon wraps around the tree → gifts drop in → ornaments and lights start twinkling. The tree rotates on its own.

**Live demo:** https://jjuiyuc.github.io/xmas_tree/ (a JavaScript port in `docs/` that also works on phones)

## Run

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python tree.py
```

## Controls

- `A`: toggle auto-rotate (on by default)
- Mouse drag / `←` `→`: rotate manually
- `R`: replay the animation
- `Esc`: quit
- `python tree.py --snap 3,14`: render without opening a window and save screenshots at the given seconds
