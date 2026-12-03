/* =====================================================================
 * OPENS — "true to the document" engine
 * Source: Foster, Tarmizi, Tayeb, Chang, Zin & Halim (1986).
 *   Fertiliser recommendations for oil palm in Peninsular Malaysia
 *   (First approximation). PORIM Technology No. 13.
 *
 * The document does not print its regression coefficients (they are in
 * PORIM Occ. Papers 15 & 16). It DOES print the full outputs of those
 * equations. This engine therefore reproduces the document by:
 *   1. Mature N & K   -> Appendix C tables (C1–C16), n-linear interpolation
 *                        of the printed rows; market interpolation between
 *                        poor/average/good (ratio 0.8 / 1.0 / 1.4).
 *   2. Response grid  -> Appendix B tables (B1–B11), 9×9 AS×KCl yields,
 *                        with the document's profit method (Table 5):
 *                        M = max profit; P = max profit with ≥20% return
 *                        on the last kg of fertiliser.
 *   3. Immature N & K -> Table 2 (+ legume-cover adjustment)
 *   4. Immature P & Mg-> Table 3
 *   5. Mature P & Mg  -> text rules, p.15–16
 * Every number shown traces to a printed table.
 * ===================================================================== */
(function (global) {
  'use strict';
  const D = () => global.OPENS_DATA;

  const SEDENTARY = ['Batu Anam', 'Bungor', 'Durian', 'Munchong', 'Pohoi', 'Rengam', 'Serdang'];
  const ALLUVIAL = ['Briah', 'Carey', 'Linau', 'Selangor'];
  const MARKET = { poor: 0.8, avg: 1.0, good: 1.4 };

  function soilGroup(series) {
    if (SEDENTARY.includes(series)) return 'sedentary';
    if (ALLUVIAL.includes(series)) return 'alluvial';
    return null;
  }

  /* ---------- n-linear interpolation over printed table rows ---------- */
  function bracket(values, x) {
    const v = [...new Set(values)].sort((a, b) => a - b);
    if (v.length === 1) return { lo: v[0], hi: v[0], w: 0, clamped: x !== v[0], range: [v[0], v[0]] };
    let clamped = false;
    if (x <= v[0]) { clamped = x < v[0]; return { lo: v[0], hi: v[0], w: 0, clamped, range: [v[0], v[v.length - 1]] }; }
    if (x >= v[v.length - 1]) { clamped = x > v[v.length - 1]; return { lo: v[v.length - 1], hi: v[v.length - 1], w: 0, clamped, range: [v[0], v[v.length - 1]] }; }
    for (let i = 0; i < v.length - 1; i++) {
      if (x >= v[i] && x <= v[i + 1]) return { lo: v[i], hi: v[i + 1], w: (x - v[i]) / (v[i + 1] - v[i]), clamped: false, range: [v[0], v[v.length - 1]] };
    }
  }

  function interpRows(rows, dims, query, fields) {
    const br = {};
    const warnings = [];
    dims.forEach(d => {
      br[d] = bracket(rows.map(r => r[d]), query[d]);
      if (br[d].clamped) warnings.push(`${d} = ${query[d]} is outside the printed table range (${br[d].range[0]}–${br[d].range[1]}); value clamped to ${query[d] < br[d].range[0] ? br[d].range[0] : br[d].range[1]}.`);
    });
    const out = {}; fields.forEach(f => out[f] = 0);
    const used = [];
    const n = dims.length;
    for (let mask = 0; mask < (1 << n); mask++) {
      let w = 1; const corner = {};
      dims.forEach((d, i) => {
        const hi = (mask >> i) & 1;
        corner[d] = hi ? br[d].hi : br[d].lo;
        w *= hi ? br[d].w : (1 - br[d].w);
      });
      if (w === 0) continue;
      const row = rows.find(r => dims.every(d => Math.abs(r[d] - corner[d]) < 1e-9));
      if (!row) throw new Error('Missing table row for ' + JSON.stringify(corner));
      fields.forEach(f => out[f] += w * getPath(row, f));
      used.push({ row, weight: w });
    }
    return { values: out, used, warnings };
  }
  function getPath(o, p) { return p.split('.').reduce((a, k) => a[k], o); }

  /* ---------- market interpolation (poor 0.8 / avg 1.0 / good 1.4) ---------- */
  function marketWeights(ratio) {
    const pts = [['poor', 0.8], ['avg', 1.0], ['good', 1.4]];
    if (ratio <= 0.8) return { weights: { poor: 1 }, clamped: ratio < 0.8 };
    if (ratio >= 1.4) return { weights: { good: 1 }, clamped: ratio > 1.4 };
    for (let i = 0; i < 2; i++) {
      const [a, ra] = pts[i], [b, rb] = pts[i + 1];
      if (ratio >= ra && ratio <= rb) { const w = (ratio - ra) / (rb - ra); return { weights: { [a]: 1 - w, [b]: w }, clamped: false }; }
    }
  }

  /** Document market ratio: value of 1 t CPO / (cost of 1 t AS + 1 t KCl).
   *  Document equates FFB value to ~1/5 of CPO value (p.11: $160 FFB ≈ $800 CPO). */
  function marketRatio({ cpoPrice, ffbPrice, asPrice, kclPrice }) {
    const cpo = cpoPrice || (ffbPrice ? ffbPrice * 5 : 0);
    return cpo / (asPrice + kclPrice);
  }

  /* ---------- MATURE: Appendix C ---------- */
  function matureRecommendation(inp) {
    const data = D();
    const series = inp.series;
    const group = soilGroup(series);
    const tbl = data.C[series];
    if (!tbl) throw new Error('No Appendix C table for ' + series);
    const warnings = [];
    let dims, query;
    if (group === 'sedentary') {
      const kteb = inp.kTebPct != null ? inp.kTebPct : (inp.extrK / inp.teb) * 100;
      dims = ['age', 'rain', 'slope', 'kteb'];
      query = { age: inp.age, rain: inp.rainfall, slope: inp.slope, kteb };
    } else {
      dims = tbl.dims; // alluvial tables differ (drainage / rain / extrK)
      query = { age: inp.age, rain: inp.rainfall, drainage: inp.drainage, extrk: inp.extrK };
    }
    const fields = ['y0', 'poor.as', 'poor.kcl', 'poor.y', 'avg.as', 'avg.kcl', 'avg.y', 'good.as', 'good.kcl', 'good.y'];
    const r = interpRows(tbl.rows, dims, query, fields);
    warnings.push(...r.warnings);
    if (r.used.some(u => u.row.misprint)) warnings.push('One of the table rows used contains a known misprint in the document (optimum yield printed below the unfertilised yield). Treat the poor-market yield with caution.');

    const scen = {};
    ['poor', 'avg', 'good'].forEach(m => scen[m] = { as: r.values[m + '.as'], kcl: r.values[m + '.kcl'], y: r.values[m + '.y'] });

    let chosen, ratio = null, mw = null;
    if (inp.market && MARKET[inp.market]) {
      chosen = { ...scen[inp.market], label: inp.market };
    } else {
      ratio = marketRatio(inp.prices);
      mw = marketWeights(ratio);
      if (mw.clamped) warnings.push(`Market ratio ${ratio.toFixed(2)} lies outside the document's range 0.8–1.4; nearest market scenario used.`);
      chosen = { as: 0, kcl: 0, y: 0, label: 'interpolated' };
      Object.entries(mw.weights).forEach(([m, w]) => { chosen.as += w * scen[m].as; chosen.kcl += w * scen[m].kcl; chosen.y += w * scen[m].y; });
    }
    return {
      series, group, table: tbl.id + (tbl.id2 ? ' / ' + tbl.id2 : ''), header: tbl.header,
      query, dims, y0: r.values.y0, scenarios: scen, chosen, ratio, marketWeights: mw,
      usedRows: r.used, warnings
    };
  }

  /* ---------- Appendix B response surface + Table 5 economics ---------- */
  function responseEconomics(series, { ffbPrice, asPrice, kclPrice, density, minReturn = 0.20 }) {
    const B = D().B[series];
    if (!B) return null;
    const dens = density || B.density;
    const g = B.grid; // g[as][kcl], as & kcl 0..8
    const costAS = dens * asPrice / 1000;   // per kg/palm, per ha
    const costK = dens * kclPrice / 1000;
    const y00 = g[0][0];
    const profit = g.map((row, a) => row.map((y, k) => (y - y00) * ffbPrice - a * costAS - k * costK));
    // Document p.11: P = "maximum profit with a return of at least 20% on the last kg of fertiliser".
    // Formalised as maximising (Y−Y00)·FFB − 1.2 × fertiliser cost; validated by build_data.py:
    // reproduces the worked example (Table 5: P = 4 AS + 3 KCl) and all 33 printed a/b/c optima
    // in Appendix B within the 0.1 t/ha print rounding.
    let M = null, P = null;
    for (let a = 0; a <= 8; a++) for (let k = 0; k <= 8; k++) {
      const p = profit[a][k];
      const adj = (g[a][k] - y00) * ffbPrice - (1 + minReturn) * (a * costAS + k * costK);
      if (!M || p > M.profit) M = { as: a, kcl: k, profit: p, y: g[a][k] };
      if (!P || adj > P.adj) P = { as: a, kcl: k, profit: p, adj, y: g[a][k] };
    }
    return { table: B.id, header: B.header, grid: g, profit, M, P, markers: B.markers, costAS, costK,
      // Supplementary (NOT in PORIM Tech. 13): MEDS-style grids for comparison
      revenue: g.map(row => row.map(y => (y - y00) * ffbPrice)),
      cost: g.map((row, a) => row.map((_, k) => a * costAS + k * costK)),
      crr: g.map((row, a) => row.map((y, k) => { const rev = (y - y00) * ffbPrice, c = a * costAS + k * costK; return (a === 0 && k === 0) ? null : (rev > 0 ? c / rev : null); })) };
  }

  /* ---------- IMMATURE: Table 2 & 3 ---------- */
  function immatureRecommendation({ series, age, legume = 'average', planting = 'new' }) {
    const t2 = D().table2, t3 = D().table3;
    const a = Math.min(8, Math.max(1, Math.round(age)));
    const warnings = [];
    if (age !== a) warnings.push(`Table 2/3 are given per whole year 1–8; year ${a} used.`);
    let as = t2.AS[series][a - 1];
    const kcl = t2.KCl[series][a - 1];
    let legumeAdj = 0;
    if (legume === 'none') legumeAdj = t2.legumeAdd[a - 1];
    if (legume === 'vigorous') legumeAdj = -t2.legumeSubtract[a - 1];
    as = Math.max(0, as + legumeAdj);
    const group = soilGroup(series);
    let p3;
    if (group === 'alluvial') p3 = t3.alluvial[a - 1];
    else p3 = planting === 'replant' ? t3.sedentaryReplant[a - 1] : t3.sedentaryNew[a - 1];
    const notes = [];
    if (series === 'Linau') notes.push('Table 2 note: an equivalent amount of bunch ash should be applied on Linau series instead of KCl.');
    notes.push('Apply 100 g CIRP in the planting hole on all soils (p.8).');
    if (a <= 2) notes.push('Placement: within the weeded circle (palms ≤ 2 years) (p.4).');
    else if (a <= 6) notes.push('Placement: broad circular band just within the periphery of the canopy (3–6 year palms) (p.4).');
    else notes.push('Placement: roots interpenetrate; little difference where N and K are placed (p.4).');
    if (a <= 2) notes.push('Frequency: N and K 3–4 times a year (poorly developed roots) (p.4).');
    else notes.push('Frequency: N and K at least twice a year (years 3–8); rock phosphate & kieserite at half the N/K frequency (p.4).');
    if (group === 'sedentary' && p3.kies > kcl) notes.push('Document p.16: kieserite rate should not exceed the KCl rate.');
    return { series, group, age: a, as, kcl, legumeAdj, cirp: p3.cirp, kieserite: p3.kies, warnings, notes,
             table: 'Table 2 & Table 3' };
  }

  /* ---------- MATURE P & Mg (text rules p.15–16) ---------- */
  function matureP_Mg({ series, age, leafMgDeficient, kclRate }) {
    const group = soilGroup(series);
    const notes = [];
    let cirp, kies;
    if (group === 'alluvial') {
      cirp = 2.0;
      kies = 0;
      notes.push('Coastal alluvial soils: keep 2 kg CIRP/palm/yr (no decrease after year 8 — P response increases with time) (p.15).');
      notes.push('Coastal alluvial soils are high in available Mg — no supplementary Mg needed (p.16).');
    } else {
      cirp = 2.5;
      notes.push('Sedentary soils after year 8: average 2.5 kg CIRP/palm/yr (≥2 kg profitable; 3 kg on poorer soils) (p.15).');
      if (leafMgDeficient) {
        kies = Math.min(1.0, kclRate != null ? kclRate : 1.0);
        notes.push('Mature sedentary: Mg only where leaf analysis indicates a need; ≤1 kg kieserite/palm/yr and not more than the KCl rate (p.16).');
      } else {
        kies = 0;
        notes.push('Mature sedentary: no Mg unless leaf analysis indicates a necessity (p.16).');
      }
    }
    notes.push('Inadequate P limits the response to N and K — maintain substantial P rates (p.15).');
    return { cirp, kieserite: kies, notes };
  }

  function applicationGuidance(isMature) {
    if (!isMature) return [];
    return [
      'Frequency (mature, fully developed roots): once a year is adequate (twice a year beneficial up to year 8) (p.4).',
      'If applied only once a year, avoid wet months (leaching/run-off) — rainfall peaks Oct–Dec and sometimes Apr–May (p.3–4).',
      'Do not apply only once a year in a new position — roots will not have developed there (p.4).',
      'Placement: little difference where N and K are placed; K uptake slightly better in avenues and frond piles (p.4).',
      'Rock phosphate: spread over as wide an area as possible, at half the N/K frequency (p.4).',
    ];
  }

  /* ---------- validity checks (document scope) ---------- */
  function validity({ series, age, rainfall, soilOther }) {
    const w = [];
    if (soilOther) w.push('Document scope: recommendations are valid only for normal sedentary soils (sedimentary/igneous) and coastal marine alluvium. Peat, volcanic and riverine alluvium soils are NOT covered (p.2).');
    if (rainfall != null && (rainfall < 1600 || rainfall > 2400)) w.push(`Annual rainfall ${rainfall} mm is outside 1600–2400 mm — predictions cannot be used with confidence (p.3, p.26).`);
    if (age > 16) w.push('Appendix C covers palm ages up to 16 years; older palms are clamped to the 16-year rows.');
    if (soilGroup(series) === 'sedentary' && age > 8 && age < 10) w.push('Sedentary Appendix C tables start at 10 years; age 9 uses the 10-year rows.');
    return w;
  }

  global.OPENS = { SEDENTARY, ALLUVIAL, MARKET, soilGroup, marketRatio, marketWeights,
    matureRecommendation, responseEconomics, immatureRecommendation, matureP_Mg,
    applicationGuidance, validity, _interpRows: interpRows };
})(typeof window !== 'undefined' ? window : globalThis);
