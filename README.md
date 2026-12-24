# ASCII Christmas Tree 🎄

用 Python（numpy + pygame）做的 3D ASCII 字元聖誕樹動畫：下雪 → 樹長出來 → 雪地 → 星星 → 緞帶纏繞 → 禮物掉落 → 彩球與燈光閃爍，並會自動旋轉。

**線上版：** https://jjuiyuc.github.io/xmas_tree/ （`docs/` 內的 JavaScript 移植版，手機也能看）

## 執行

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python tree.py
```

## 操作

- `A`：自動旋轉 開／關（預設開）
- 滑鼠拖曳 / `←` `→`：手動旋轉
- `R`：重播動畫
- `Esc`：離開
- `python tree.py --snap 3,14`：不開視窗，直接存指定秒數的截圖
