# ASCII Christmas Tree 🎄

A 3D Christmas tree animation drawn with colored ASCII characters, made in Python (numpy + pygame). It plays as a 50-second loop in the snow: the tree grows up out of the ground, a gold ribbon winds around it from the bottom up, ornaments and a gift appear, and the star lights up while the tree keeps slowly turning on its own.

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
