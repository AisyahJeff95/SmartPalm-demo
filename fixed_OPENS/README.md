# OPENS — True-to-Document Version

This tool reproduces **PORIM Technology No. 13 (1986)**: Foster, Tarmizi, Tayeb, Chang, Zin & Halim, *Fertiliser recommendations for oil palm in Peninsular Malaysia (First approximation)*.

Open `index.html` in a browser. It needs no server or build step.

## Files
| File | Purpose |
|---|---|
| `index.html` | The user interface. |
| `opens_engine.js` | The calculation engine (`window.OPENS`). It has no UI code, so it can be reused in the main dashboard. |
| `opens_data.js` | **Generated** data: Tables 1, 2, 3, 6a and 6b, Appendix B (B1–B11), Appendix C (C1–C16), validation results and errata. |
| `build_data.py` | Rebuilds `opens_data.js` from `data/raw/` and runs the validation suite. |
| `data/raw/pNN.json` | Transcriptions of each scanned page. Each page was transcribed twice independently, compared cell by cell, and any disagreements resolved against the scan. |
| `source_pages/pNN.jpg` | The 49 scanned pages at 2000 px. The UI links to them. |

## Method
The document describes five regression equations but **does not print their coefficients**. Those are in PORIM Occasional Papers 15 and 16. The document does print the equations' complete outputs, and this tool reproduces those outputs:

- **Mature palms, N and K (Appendix C).** The tool interpolates between the printed rows. Sedentary soils vary by age (10–16), rainfall (1800 or 2200 mm), slope score (0, 0.5 or 1) and K/TEB (5, 10 or 15 %). Alluvial soils vary by drainage, rainfall (1700, 1900 or 2100 mm) and extractable K.
- **Market.** The market ratio is CPO ÷ (1 t AS + 1 t KCl). The document's poor, average and good markets are 0.8, 1.0 and 1.4; ratios in between are interpolated.
- **Economics (Appendix B, Tables 4–5).** The optimum is the maximum profit with at least 20% return on the last kg of fertiliser. This is implemented as maximising (Y − Y₀)·FFB − 1.2 × fertiliser cost.
- **Immature palms.** Table 2 (with the legume-cover adjustment) and Table 3.
- **Mature P and Mg.** Text rules on p.15–16.

## Validation (`python3 build_data.py`)
**112/112 checks pass**, including:
- Every Appendix C table is a complete grid of all factor combinations.
- The worked example in Table 5 is reproduced: P = 4 AS + 3 KCl (\$273/ha) and M = 6 AS + 4 KCl (\$287/ha).
- All 33 optima printed in Appendix B (a, b, c) are reproduced to within the 0.1 t/ha print rounding.
- Interpolating Appendix C at each average site gives the Appendix B baseline yield to within 0.1 t/ha.
- The values in Table 6a match the Appendix B markers.
- The document's own example on p.15 is reproduced exactly. For Rengam, 14 years old, slope 0.5, K/TEB 10% and an average market:
  - at 1800 mm: 4 AS + 2 KCl
  - at 2200 mm: 6 AS + 2 KCl
  - at 2000 mm: 5 AS + 2 KCl, about 25.4 t/ha

## Document errata found
1. **Table B11** is titled "LINAU", but the index and the site values show it is **Serdang**.
2. **Table C10 (Munchong).** In the row for age 12, 1800 mm, slope 1 and K/TEB 10%, the poor-market optimum yield is printed as 21.8. That is below the 24.3 t/ha yield without fertiliser, which is impossible, so it is a misprint. The printed value is kept, and the UI flags it whenever that row is used.

## Scope (from the document)
- Covers normal sedentary soils and coastal marine alluvial soils in Peninsular Malaysia only. Peat, volcanic and riverine soils are excluded.
- Valid for annual rainfall of 1600–2400 mm, without marked wet or dry seasons.
- Mature tables cover palms aged 10–16 years (alluvial tables: more than 8 years). Immature tables cover years 1–8.
