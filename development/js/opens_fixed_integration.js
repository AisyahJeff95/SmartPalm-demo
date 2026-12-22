/* ============================================================================
 * PalmNex Comprehensive — True-to-Document OPENS (PORIM Tech. 13, 1986)
 * + Satellite Foliar Deficit Integration (N, K, P, Mg, B, Ca)
 * Local Preview Integration Script (non-destructive overlay on comprehensive.html)
 * ============================================================================ */
(function () {
    'use strict';

    if (typeof window.OPENS === 'undefined' || typeof window.OPENS_DATA === 'undefined') {
        console.error('[OPENS Fixed] window.OPENS or window.OPENS_DATA not loaded.');
        return;
    }

    const OPENS = window.OPENS;

    // State for the active Fixed-OPENS run
    window.fixedOpensState = {
        mode: 'mature',        // 'mature' | 'immature'
        soilType: 'Inland',    // 'Inland' | 'Alluvial'
        series: 'Rengam',
        age: 12,
        density: 148,
        rainfall: 2000,
        slope: 0.5,
        drainage: 1,
        extrK: 0.13,
        teb: 1.3,
        kTebPct: 10.0,
        marketMode: 'prices',  // 'poor' | 'avg' | 'good' | 'prices'
        ffbPrice: 800,
        cpoPrice: 4000,
        asPrice: 1500,
        kclPrice: 2500,
        legume: 'average',
        planting: 'new',
        leafMgDeficient: false,
        matureRec: null,
        econ: null,
        immatureRec: null,
        maturePMg: null,
        warnings: [],
        selectedAS: 4,
        selectedKCl: 3,
        selectedYield: 0,
        selectedProfit: 0,
        integrated6: null
    };

    // Foster soil-specific optimum targets (from PalmnexMPOB_Fertilizer_Calculator.xlsx)
    const FOSTER_TARGETS = {
        Inland:   { N: 2.763, P: 0.1678, K: 1.087, Mg: 0.269,  B: 15.0, Ca: 0.60 },
        Alluvial: { N: 2.603, P: 0.1620, K: 0.903, Mg: 0.2876, B: 15.0, Ca: 0.60 }
    };

    function getFosterRatingAndAdj(satVal, targetVal) {
        const ratio = (targetVal > 0 && satVal > 0) ? (satVal / targetVal) : 1.0;
        if (ratio >= 1.05) return { ratio, rating: 'Excessive',             adj: -0.5 };
        if (ratio >= 0.92) return { ratio, rating: 'Satisfactory / Optimum', adj:  0.0 };
        if (ratio >= 0.80) return { ratio, rating: 'Low / Mild Deficit',     adj:  0.5 };
        if (ratio >= 0.65) return { ratio, rating: 'Deficient',              adj:  1.5 };
        return                    { ratio, rating: 'Very Deficient',         adj:  2.5 };
    }

    function getCurrentFoliarNutrients() {
        const cn = (typeof currentNutrients !== 'undefined' && currentNutrients) ? currentNutrients : {};
        return {
            N:  parseFloat(cn.N)  || 2.45,
            P:  parseFloat(cn.P)  || 0.145,
            K:  parseFloat(cn.K)  || 1.02,
            Mg: parseFloat(cn.Mg) || 0.23,
            B:  parseFloat(cn.B)  || 15.2,
            Ca: parseFloat(cn.Ca) || 0.62
        };
    }

    /**
     * Computes integrated 6-nutrient recommendations:
     *  - N & K (AS & KCl product kg/palm): OPENS Baseline + Satellite Deficit Adjustment
     *  - P & Mg (CIRP & Kieserite product kg/palm): PORIM/Foster Baseline + Foster 5-Tier Satellite Adj
     *  - B & Ca (HGFB & GML product kg/palm): Satellite Threshold Tiers
     */
    function computeIntegratedSixNutrients(state) {
        const nut = getCurrentFoliarNutrients();
        const isAlluvial = state.soilType === 'Alluvial';
        const targets = isAlluvial ? FOSTER_TARGETS.Alluvial : FOSTER_TARGETS.Inland;
        const density = state.density || 148;

        // 1. N (AS) & K (KCl) — OPENS Baseline + Satellite Deficit Adjustment
        const baseAS  = state.selectedAS;
        const baseKCl = state.selectedKCl;

        const nDefRatio = (targets.N > 0) ? ((targets.N - nut.N) / targets.N) : 0;
        const kDefRatio = (targets.K > 0) ? ((targets.K - nut.K) / targets.K) : 0;

        const adjAS  = parseFloat((baseAS * nDefRatio).toFixed(2));
        const adjKCl = parseFloat((baseKCl * kDefRatio).toFixed(2));

        const finalAS  = Math.max(0, parseFloat((baseAS + adjAS).toFixed(2)));
        const finalKCl = Math.max(0, parseFloat((baseKCl + adjKCl).toFixed(2)));

        // 2. P (CIRP) & Mg (Kieserite) — PORIM Baseline + Foster 5-Tier Satellite Adjustment
        const pTier  = getFosterRatingAndAdj(nut.P, targets.P);
        const mgTier = getFosterRatingAndAdj(nut.Mg, targets.Mg);

        let baseCIRP = 2.5, baseKies = 0.0;
        if (state.mode === 'immature' && state.immatureRec) {
            baseCIRP = state.immatureRec.cirp;
            baseKies = state.immatureRec.kieserite;
        } else if (state.maturePMg) {
            baseCIRP = state.maturePMg.cirp;
            baseKies = state.maturePMg.kieserite;
        } else {
            baseCIRP = isAlluvial ? 2.0 : 2.5;
            baseKies = 0.0;
        }

        const finalCIRP = Math.max(0, parseFloat((baseCIRP + pTier.adj).toFixed(2)));
        // On Coastal Alluvial, PORIM notes Mg is naturally abundant; still allow adjustment if deficient
        let finalKies = Math.max(0, parseFloat((baseKies + mgTier.adj).toFixed(2)));
        if (!isAlluvial && finalKCl > 0 && finalKies > finalKCl) {
            finalKies = finalKCl; // PORIM Tech 13 p.16: Kieserite rate should not exceed KCl rate
        }

        // 3. Boron (HGFB product kg/palm) — 4-tier satellite threshold
        let finalB, bStatus;
        if (nut.B >= 25.0) { finalB = 0.00; bStatus = 'High / Excessive'; }
        else if (nut.B >= 15.0) { finalB = 0.10; bStatus = 'Sufficient (Maintenance)'; }
        else if (nut.B >= 10.0) { finalB = 0.15; bStatus = 'Deficient'; }
        else { finalB = 0.20; bStatus = 'Very Deficient (Capped)'; }

        // 4. Calcium (GML product kg/palm) — 3-tier satellite threshold
        let finalCa, caStatus;
        if (nut.Ca >= 0.60) { finalCa = 0.50; caStatus = 'Sufficient (or 0 with CIRP)'; }
        else if (nut.Ca >= 0.50) { finalCa = 1.00; caStatus = 'Deficient'; }
        else { finalCa = 1.50; caStatus = 'Very Deficient'; }

        return {
            density,
            nutrients: nut,
            targets,
            rows: [
                {
                    key: 'N', element: 'Nitrogen (N)', satStr: `${nut.N.toFixed(2)}%`, targetStr: `${targets.N.toFixed(2)}%`,
                    status: nut.N < targets.N ? `Deficient (${(nDefRatio * 100).toFixed(1)}%)` : 'Sufficient',
                    baseline: baseAS, adj: adjAS, finalPalm: finalAS, finalHa: finalAS * density,
                    product: 'Ammonium Sulphate (AS, 21% N)', source: 'OPENS + Sat Adj'
                },
                {
                    key: 'K', element: 'Potassium (K)', satStr: `${nut.K.toFixed(2)}%`, targetStr: `${targets.K.toFixed(2)}%`,
                    status: nut.K < targets.K ? `Deficient (${(kDefRatio * 100).toFixed(1)}%)` : 'Sufficient',
                    baseline: baseKCl, adj: adjKCl, finalPalm: finalKCl, finalHa: finalKCl * density,
                    product: 'Muriate of Potash (KCl/MOP, 60% K₂O)', source: 'OPENS + Sat Adj'
                },
                {
                    key: 'P', element: 'Phosphorus (P)', satStr: `${nut.P.toFixed(3)}%`, targetStr: `${targets.P.toFixed(3)}%`,
                    status: `${pTier.rating} (r=${pTier.ratio.toFixed(2)})`,
                    baseline: baseCIRP, adj: pTier.adj, finalPalm: finalCIRP, finalHa: finalCIRP * density,
                    product: 'Rock Phosphate (CIRP, 13% P)', source: 'PORIM + Foster Tier'
                },
                {
                    key: 'Mg', element: 'Magnesium (Mg)', satStr: `${nut.Mg.toFixed(2)}%`, targetStr: `${targets.Mg.toFixed(2)}%`,
                    status: `${mgTier.rating} (r=${mgTier.ratio.toFixed(2)})`,
                    baseline: baseKies, adj: mgTier.adj, finalPalm: finalKies, finalHa: finalKies * density,
                    product: 'Kieserite (16% Mg / 27% MgO)', source: 'PORIM + Foster Tier'
                },
                {
                    key: 'B', element: 'Boron (B)', satStr: `${nut.B.toFixed(1)} ppm`, targetStr: '15.0 ppm',
                    status: bStatus,
                    baseline: 0.10, adj: parseFloat((finalB - 0.10).toFixed(2)), finalPalm: finalB, finalHa: finalB * density,
                    product: 'Borate / HGFB (48% B₂O₃)', source: 'Satellite Threshold'
                },
                {
                    key: 'Ca', element: 'Calcium (Ca)', satStr: `${nut.Ca.toFixed(2)}%`, targetStr: '0.60%',
                    status: caStatus,
                    baseline: 0.50, adj: parseFloat((finalCa - 0.50).toFixed(2)), finalPalm: finalCa, finalHa: finalCa * density,
                    product: 'GML / Dolomite', source: 'Satellite Threshold'
                }
            ]
        };
    }

    /* ========================================================================
     * 1. Upgrade the Inland & Alluvial Input Modals in the DOM
     * ======================================================================== */
    function upgradeModalsDOM() {
        // Add a subtle Local Preview badge in the top bar if present
        const banner = document.createElement('div');
        banner.id = 'fixed-opens-preview-banner';
        banner.style.cssText = 'position:fixed;bottom:12px;right:12px;z-index:99999;background:#0b3d2e;color:#ecfdf5;border:1.5px solid #4ade80;border-radius:999px;padding:6px 14px;font-size:12px;font-weight:700;box-shadow:0 6px 20px rgba(0,0,0,0.35);font-family:Inter,system-ui,sans-serif;';
        banner.innerHTML = 'LOCAL PREVIEW · Fixed OPENS (PORIM Tech. 13) + Satellite Adj';
        document.body.appendChild(banner);

        // --- Upgrade Inland Modal ---
        const inlandModal = document.getElementById('modal-eds-inland');
        if (inlandModal) {
            const h3 = inlandModal.querySelector('.modal-header h3');
            if (h3) h3.innerHTML = 'Inland (Sedentary) Soil — OPENS (PORIM Tech. 13)';

            const body = inlandModal.querySelector('.modal-body');
            if (body) {
                body.innerHTML = `
                <div style="background:#f0fdf4;border:1px solid #86efac;border-radius:6px;padding:8px 12px;margin-bottom:12px;font-size:12px;color:#14532d;">
                    <strong>True-to-Document OPENS (Foster et al., 1986 · PORIM Tech. 13):</strong> Uses per-series Appendix B (9×9 AS×KCl, 0–8 kg) &amp; Appendix C tables, ≥20% marginal return optimum (<strong>P</strong>), Immature Tables 2–3 (age ≤ 8), and Satellite Foliar Adjustment.
                </div>
                <div class="modal-columns">
                    <div class="modal-column-item">
                        <div class="modal-column-title">Soil Series &amp; Stand</div>
                        <table class="grid-inputs-table">
                            <tr><td><label>Sedentary Soil Series</label></td><td>
                                <select id="inland-series" style="width:100%;padding:5px;border-radius:4px;border:1px solid #cbd5e1;">
                                    <option value="Rengam" selected>Rengam — Deep granite clay (default inland)</option>
                                    <option value="Bungor">Bungor — Shale/sandstone sandy clay</option>
                                    <option value="Munchong">Munchong — Deep friable shale clay</option>
                                    <option value="Serdang">Serdang — Sandstone sandy clay loam</option>
                                    <option value="Durian">Durian — Shallow/moderate shale clay</option>
                                    <option value="Batu Anam">Batu Anam — Compact pale shale clay</option>
                                    <option value="Pohoi">Pohoi — Moderately deep shale clay</option>
                                </select>
                                <div id="inland-series-autodetect" style="font-size:11px;color:#15803d;margin-top:3px;font-weight:600;"></div>
                            </td></tr>
                            <tr><td><label>Palm age (Year)</label></td><td><input id="inland-age" type="number" value="12" min="1" max="30"></td></tr>
                            <tr><td><label>Planting density (palms/ha)</label></td><td><input id="inland-density" type="number" value="148" min="100" max="200"></td></tr>
                            <tr><td><label>Slope score (0=flat, 0.5=mod, 1=steep)</label></td><td>
                                <select id="inland-slope" style="width:100%;padding:5px;border-radius:4px;border:1px solid #cbd5e1;">
                                    <option value="0">0 — Flat / Undulating</option>
                                    <option value="0.5" selected>0.5 — Moderate</option>
                                    <option value="1">1.0 — Steep</option>
                                </select>
                            </td></tr>
                            <tr><td><label>Annual rainfall (mm/year)</label></td><td><input id="inland-rainfall" type="number" value="2000" min="1000" max="4500" step="50"></td></tr>
                            <tr><td><label>Legume cover (if age ≤ 8)</label></td><td>
                                <select id="inland-legume" style="width:100%;padding:5px;border-radius:4px;border:1px solid #cbd5e1;">
                                    <option value="average" selected>Average</option>
                                    <option value="none">None / Poor (+AS)</option>
                                    <option value="vigorous">Vigorous (−AS)</option>
                                </select>
                            </td></tr>
                            <tr><td><label>Planting type (if age ≤ 8)</label></td><td>
                                <select id="inland-planting" style="width:100%;padding:5px;border-radius:4px;border:1px solid #cbd5e1;">
                                    <option value="new" selected>New planting</option>
                                    <option value="replant">Replant</option>
                                </select>
                            </td></tr>
                        </table>
                    </div>
                    <div class="modal-column-item">
                        <div class="modal-column-title">Soil Potassium (Appendix C)</div>
                        <table class="grid-inputs-table">
                            <tr><td><label>Extractable K (cmol/kg)</label></td><td><input id="inland-extractable" type="number" value="0.13" min="0.01" max="5" step="0.01"></td></tr>
                            <tr><td><label>Total extractable bases TEB (cmol/kg)</label></td><td><input id="inland-teb" type="number" value="1.30" min="0.1" max="30" step="0.1"></td></tr>
                        </table>
                        <div class="modal-column-title" style="margin-top:14px;">Market &amp; Economic Parameters</div>
                        <table class="grid-inputs-table">
                            <tr><td><label>Market Mode</label></td><td>
                                <select id="inland-market-mode" style="width:100%;padding:5px;border-radius:4px;border:1px solid #cbd5e1;">
                                    <option value="prices" selected>From prices (below)</option>
                                    <option value="poor">Poor (ratio 0.8)</option>
                                    <option value="avg">Average (ratio 1.0)</option>
                                    <option value="good">Good (ratio 1.4)</option>
                                </select>
                            </td></tr>
                            <tr><td><label>Price for FFB (RM/tonne)</label></td><td><input id="inland-cost-ffb" type="number" value="800" min="100" max="5000" step="10"></td></tr>
                            <tr><td><label>Cost of AS / SOA (RM/tonne)</label></td><td><input id="inland-cost-sa" type="number" value="1500" min="100" max="5000" step="50"></td></tr>
                            <tr><td><label>Cost of KCl / MOP (RM/tonne)</label></td><td><input id="inland-cost-kcl" type="number" value="2500" min="100" max="5000" step="50"></td></tr>
                        </table>
                        <input id="inland-drainage" type="hidden" value="1">
                        <input id="inland-consistency" type="hidden" value="1">
                        <input id="inland-root" type="hidden" value="0.2">
                        <input id="inland-organic" type="hidden" value="2">
                        <input id="inland-silt" type="hidden" value="18">
                    </div>
                </div>
                <button class="modal-calc-btn" onclick="calculateEDSInland()">▶ Calculate OPENS (PORIM Tech. 13) + Satellite Adj</button>
                `;
            }
        }

        // --- Upgrade Coastal (Alluvial) Modal ---
        const alluvialModal = document.getElementById('modal-eds-alluvial');
        if (alluvialModal) {
            const h3 = alluvialModal.querySelector('.modal-header h3');
            if (h3) h3.innerHTML = 'Coastal (Alluvial) Soil — OPENS (PORIM Tech. 13)';

            const body = alluvialModal.querySelector('.modal-body');
            if (body) {
                body.innerHTML = `
                <div style="background:#eff6ff;border:1px solid #93c5fd;border-radius:6px;padding:8px 12px;margin-bottom:12px;font-size:12px;color:#1e3a8a;">
                    <strong>True-to-Document Coastal Alluvial OPENS (PORIM Tech. 13):</strong> Replaces the broken Alluvial polynomial with validated Appendix B (9×9 AS×KCl, 0–8 kg) &amp; Appendix C tables for Briah, Carey, Linau &amp; Selangor series.
                </div>
                <div class="modal-columns">
                    <div class="modal-column-item">
                        <div class="modal-column-title">Alluvial Soil Series &amp; Stand</div>
                        <table class="grid-inputs-table">
                            <tr><td><label>Coastal Soil Series</label></td><td>
                                <select id="alluvial-series" style="width:100%;padding:5px;border-radius:4px;border:1px solid #cbd5e1;">
                                    <option value="Selangor" selected>Selangor — Coastal marine clay (default)</option>
                                    <option value="Briah">Briah — Mixed riverine/marine clay</option>
                                    <option value="Carey">Carey — Coastal marine silty clay</option>
                                    <option value="Linau">Linau — Acid sulphate coastal clay</option>
                                </select>
                                <div id="alluvial-series-autodetect" style="font-size:11px;color:#1d4ed8;margin-top:3px;font-weight:600;"></div>
                            </td></tr>
                            <tr><td><label>Palm age (Year)</label></td><td><input id="alluvial-age" type="number" value="12" min="1" max="30"></td></tr>
                            <tr><td><label>Planting density (palms/ha)</label></td><td><input id="alluvial-density" type="number" value="148" min="100" max="200"></td></tr>
                            <tr><td><label>Drainage score (0=good, 0.5=mod, 1=poor)</label></td><td>
                                <select id="alluvial-drainage" style="width:100%;padding:5px;border-radius:4px;border:1px solid #cbd5e1;">
                                    <option value="0">0 — Well Drained</option>
                                    <option value="0.5">0.5 — Moderate</option>
                                    <option value="1" selected>1.0 — Poorly Drained</option>
                                </select>
                            </td></tr>
                            <tr><td><label>Annual rainfall (mm/year)</label></td><td><input id="alluvial-rainfall" type="number" value="1900" min="1000" max="4500" step="50"></td></tr>
                            <tr><td><label>Extractable K (cmol/kg)</label></td><td><input id="alluvial-extractable" type="number" value="0.40" min="0.01" max="5" step="0.05"></td></tr>
                        </table>
                    </div>
                    <div class="modal-column-item">
                        <div class="modal-column-title">Market &amp; Economic Parameters</div>
                        <table class="grid-inputs-table">
                            <tr><td><label>Market Mode</label></td><td>
                                <select id="alluvial-market-mode" style="width:100%;padding:5px;border-radius:4px;border:1px solid #cbd5e1;">
                                    <option value="prices" selected>From prices (below)</option>
                                    <option value="poor">Poor (ratio 0.8)</option>
                                    <option value="avg">Average (ratio 1.0)</option>
                                    <option value="good">Good (ratio 1.4)</option>
                                </select>
                            </td></tr>
                            <tr><td><label>Price for FFB (RM/tonne)</label></td><td><input id="alluvial-cost-ffb" type="number" value="800" min="100" max="5000" step="10"></td></tr>
                            <tr><td><label>Cost of AS / SOA (RM/tonne)</label></td><td><input id="alluvial-cost-sa" type="number" value="1500" min="100" max="5000" step="50"></td></tr>
                            <tr><td><label>Cost of KCl / MOP (RM/tonne)</label></td><td><input id="alluvial-cost-kcl" type="number" value="2500" min="100" max="5000" step="50"></td></tr>
                        </table>
                        <input id="alluvial-clay" type="hidden" value="45">
                        <input id="alluvial-tec" type="hidden" value="12.5">
                        <input id="alluvial-silt" type="hidden" value="30">
                    </div>
                </div>
                <button class="modal-calc-btn" onclick="calculateEDSAlluvial()">▶ Calculate OPENS (PORIM Tech. 13) + Satellite Adj</button>
                `;
            }
        }

        // --- Upgrade Output Modal Tabs ---
        const outputModal = document.getElementById('modal-eds-output');
        if (outputModal) {
            const tabs = outputModal.querySelector('.output-tabs');
            if (tabs) {
                tabs.innerHTML = `
                    <button class="output-tab-btn active" data-tab="yield" onclick="switchFixedOutputTab('yield', this)">9×9 Yield Grid (t/ha/yr)</button>
                    <button class="output-tab-btn" data-tab="rev" onclick="switchFixedOutputTab('rev', this)">9×9 Net Profit (RM/ha/yr)</button>
                    <button class="output-tab-btn" data-tab="crr" onclick="switchFixedOutputTab('crr', this)">Integrated 6-Nutrient Rec (OPENS + Satellite)</button>
                `;
            }
            // Add warnings banner placeholder right above tabs
            const body = outputModal.querySelector('.modal-body');
            if (body && !document.getElementById('fixed-opens-warnings')) {
                const warnDiv = document.createElement('div');
                warnDiv.id = 'fixed-opens-warnings';
                warnDiv.style.marginBottom = '10px';
                body.insertBefore(warnDiv, body.firstChild);
            }
        }
    }

    /* ========================================================================
     * 2. Calculation Engine (Replaces calculateEDSInland & calculateEDSAlluvial)
     * ======================================================================== */
    function runFixedOpens(soilType) {
        const st = window.fixedOpensState;
        st.soilType = soilType;

        if (soilType === 'Inland') {
            st.series     = (document.getElementById('inland-series') || {}).value || 'Rengam';
            st.age        = parseFloat((document.getElementById('inland-age') || {}).value) || 12;
            st.density    = parseFloat((document.getElementById('inland-density') || {}).value) || 148;
            st.slope      = parseFloat((document.getElementById('inland-slope') || {}).value);
            if (isNaN(st.slope)) st.slope = 0.5;
            st.rainfall   = parseFloat((document.getElementById('inland-rainfall') || {}).value) || 2000;
            st.extrK      = parseFloat((document.getElementById('inland-extractable') || {}).value) || 0.13;
            st.teb        = parseFloat((document.getElementById('inland-teb') || {}).value) || 1.3;
            st.kTebPct    = st.teb > 0 ? (st.extrK / st.teb) * 100 : 10.0;
            st.marketMode = (document.getElementById('inland-market-mode') || {}).value || 'prices';
            st.ffbPrice   = parseFloat((document.getElementById('inland-cost-ffb') || {}).value) || 800;
            st.asPrice    = parseFloat((document.getElementById('inland-cost-sa') || {}).value) || 1500;
            st.kclPrice   = parseFloat((document.getElementById('inland-cost-kcl') || {}).value) || 2500;
            st.legume     = (document.getElementById('inland-legume') || {}).value || 'average';
            st.planting   = (document.getElementById('inland-planting') || {}).value || 'new';
        } else {
            st.series     = (document.getElementById('alluvial-series') || {}).value || 'Selangor';
            st.age        = parseFloat((document.getElementById('alluvial-age') || {}).value) || 12;
            st.density    = parseFloat((document.getElementById('alluvial-density') || {}).value) || 148;
            st.drainage   = parseFloat((document.getElementById('alluvial-drainage') || {}).value);
            if (isNaN(st.drainage)) st.drainage = 1;
            st.rainfall   = parseFloat((document.getElementById('alluvial-rainfall') || {}).value) || 1900;
            st.extrK      = parseFloat((document.getElementById('alluvial-extractable') || {}).value) || 0.40;
            st.marketMode = (document.getElementById('alluvial-market-mode') || {}).value || 'prices';
            st.ffbPrice   = parseFloat((document.getElementById('alluvial-cost-ffb') || {}).value) || 800;
            st.asPrice    = parseFloat((document.getElementById('alluvial-cost-sa') || {}).value) || 1500;
            st.kclPrice   = parseFloat((document.getElementById('alluvial-cost-kcl') || {}).value) || 2500;
        }

        st.cpoPrice = st.ffbPrice * 5;
        const nut = getCurrentFoliarNutrients();
        st.leafMgDeficient = nut.Mg < 0.24;

        st.warnings = OPENS.validity({ series: st.series, age: st.age, rainfall: st.rainfall, soilOther: false });

        if (st.age <= 8) {
            st.mode = 'immature';
            st.immatureRec = OPENS.immatureRecommendation({
                series: st.series, age: st.age, legume: st.legume, planting: st.planting
            });
            st.matureRec = null;
            st.econ = null;
            st.maturePMg = null;
            st.warnings = st.warnings.concat(st.immatureRec.warnings || []);
            st.selectedAS = st.immatureRec.as;
            st.selectedKCl = st.immatureRec.kcl;
            st.selectedYield = 0;
            st.selectedProfit = 0;
        } else {
            st.mode = 'mature';
            const marketArg = (st.marketMode === 'prices') ? null : st.marketMode;
            st.matureRec = OPENS.matureRecommendation({
                series: st.series,
                age: st.age,
                rainfall: st.rainfall,
                slope: st.slope,
                kTebPct: st.kTebPct,
                drainage: st.drainage,
                extrK: st.extrK,
                market: marketArg,
                prices: { cpoPrice: st.cpoPrice, ffbPrice: st.ffbPrice, asPrice: st.asPrice, kclPrice: st.kclPrice }
            });
            st.econ = OPENS.responseEconomics(st.series, {
                ffbPrice: st.ffbPrice, asPrice: st.asPrice, kclPrice: st.kclPrice, density: st.density, minReturn: 0.20
            });
            st.warnings = st.warnings.concat(st.matureRec.warnings || []);

            // Default selection = P (recommended >=20% marginal return) from Appendix B grid
            st.selectedAS     = st.econ.P.as;
            st.selectedKCl    = st.econ.P.kcl;
            st.selectedYield  = st.econ.P.y;
            st.selectedProfit = st.econ.P.profit;

            st.maturePMg = OPENS.matureP_Mg({
                series: st.series, age: st.age, leafMgDeficient: st.leafMgDeficient, kclRate: st.selectedKCl
            });
        }

        st.integrated6 = computeIntegratedSixNutrients(st);

        // Sync legacy reportData so existing report pipeline has accurate state
        if (typeof reportData !== 'undefined') {
            reportData.soilType   = soilType;
            reportData.soilSeries = st.series;
            reportData.palmAge    = st.age;
            reportData.density    = st.density;
            reportData.rainfall   = st.rainfall;
            reportData.nRate      = st.selectedAS;
            reportData.kRate      = st.selectedKCl;
            reportData.yieldVal   = st.selectedYield;
            reportData.revenueVal = st.selectedProfit;
            reportData.crrVal     = (st.econ && st.econ.crr[st.selectedAS] && st.econ.crr[st.selectedAS][st.selectedKCl]) || 0;
        }

        renderFixedOutputModal();
        if (typeof closeEdsDialogs === 'function') closeEdsDialogs();
        const modal = document.getElementById('modal-eds-output');
        if (modal) modal.classList.add('active');
    }

    /* ========================================================================
     * 3. Render 9×9 Yield Grid, 9×9 Net Profit Grid & 6-Nutrient Integrated Tab
     * ======================================================================== */
    function renderFixedOutputModal() {
        const st = window.fixedOpensState;
        const titleEl = document.getElementById('output-modal-title');
        if (titleEl) {
            titleEl.innerText = `OPENS (PORIM Tech. 13) — ${st.series} (${st.soilType}, Age ${st.age} yrs)`;
        }

        // Warnings / Scope Banner
        const warnEl = document.getElementById('fixed-opens-warnings');
        if (warnEl) {
            let html = '';
            if (st.mode === 'mature' && st.matureRec) {
                const ratioStr = st.matureRec.ratio != null ? st.matureRec.ratio.toFixed(2) : st.marketMode;
                html += `<div style="background:#f0fdf4;border:1px solid #86efac;border-radius:6px;padding:8px 12px;font-size:12.5px;color:#14532d;margin-bottom:6px;display:flex;flex-wrap:wrap;gap:14px;justify-content:space-between;">
                    <span><strong>Appendix C (${st.matureRec.table}):</strong> AS = <b>${st.matureRec.chosen.as.toFixed(2)}</b> kg/palm · KCl = <b>${st.matureRec.chosen.kcl.toFixed(2)}</b> kg/palm · Yield = <b>${st.matureRec.chosen.y.toFixed(2)}</b> t/ha/yr (Y₀=${st.matureRec.y0.toFixed(1)})</span>
                    <span><strong>Market Ratio:</strong> ${ratioStr} · <strong>P (≥20% return):</strong> AS ${st.econ.P.as}, KCl ${st.econ.P.kcl} · <strong>M (Max profit):</strong> AS ${st.econ.M.as}, KCl ${st.econ.M.kcl}</span>
                </div>`;
            } else if (st.mode === 'immature' && st.immatureRec) {
                html += `<div style="background:#eff6ff;border:1px solid #93c5fd;border-radius:6px;padding:8px 12px;font-size:12.5px;color:#1e3a8a;margin-bottom:6px;">
                    <strong>Immature Palm Schedule (${st.immatureRec.table}, Year ${st.immatureRec.age}):</strong> AS = <b>${st.immatureRec.as.toFixed(2)}</b> kg/palm · KCl = <b>${st.immatureRec.kcl.toFixed(2)}</b> kg/palm · CIRP = <b>${st.immatureRec.cirp.toFixed(2)}</b> kg/palm · Kieserite = <b>${st.immatureRec.kieserite.toFixed(2)}</b> kg/palm
                </div>`;
            }
            if (st.warnings && st.warnings.length > 0) {
                html += `<div style="background:#fef3c7;border:1px solid #fcd34d;border-radius:6px;padding:7px 12px;font-size:12px;color:#92400e;">
                    <strong>Scope / Validity Notices:</strong><ul style="margin:4px 0 0;padding-left:18px;">${st.warnings.map(w => `<li>${w}</li>`).join('')}</ul>
                </div>`;
            }
            warnEl.innerHTML = html;
        }

        // Render Yield & Profit 9×9 Grids (or Immature notes)
        render9x9Grid('yield');
        render9x9Grid('rev');
        renderIntegrated6Tab();

        updateSelectedCellLabel();

        // Default to Yield tab (or Integrated 6-Nutrient tab if immature)
        const defaultTab = st.mode === 'immature' ? 'crr' : 'yield';
        const btn = document.querySelector(`#modal-eds-output .output-tab-btn[data-tab="${defaultTab}"]`);
        window.switchFixedOutputTab(defaultTab, btn);
    }

    function render9x9Grid(tabType) {
        const st = window.fixedOpensState;
        const container = document.getElementById(`${tabType}-table-container`);
        if (!container) return;

        if (st.mode === 'immature' || !st.econ) {
            container.innerHTML = `
                <div style="padding:18px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;color:#334155;">
                    <strong>Immature Palms (Age ${st.age} yrs):</strong> PORIM Tech. 13 uses fixed Tables 2 &amp; 3 schedules rather than the mature 9×9 response surface.
                    <ul style="margin-top:8px;line-height:1.6;">${(st.immatureRec.notes || []).map(n => `<li>${n}</li>`).join('')}</ul>
                </div>`;
            return;
        }

        const isProfit = (tabType === 'rev');
        const grid = isProfit ? st.econ.profit : st.econ.grid;
        const P = st.econ.P;
        const M = st.econ.M;

        let html = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;font-size:12px;flex-wrap:wrap;gap:8px;">
            <span style="font-weight:700;color:#0f172a;">${st.econ.table} — ${isProfit ? 'Net Profit over Unfertilized (RM/ha/yr)' : 'Predicted FFB Yield (t/ha/yr)'} · 9×9 Grid (0–8 kg/palm)</span>
            <span style="display:flex;gap:12px;">
                <span><span style="display:inline-block;width:11px;height:11px;background:#dcfce7;border:2px solid #16a34a;vertical-align:middle;margin-right:4px;"></span><strong>P</strong> = Recommended (≥20% return)</span>
                <span><span style="display:inline-block;width:11px;height:11px;background:#f3e8ff;border:2px solid #7c3aed;vertical-align:middle;margin-right:4px;"></span><strong>M</strong> = Max Profit</span>
                <span><span style="display:inline-block;width:11px;height:11px;background:#2563eb;vertical-align:middle;margin-right:4px;"></span>Selected</span>
            </span>
        </div>
        <div class="matrix-layout-container">
            <div class="matrix-x-label">KCl / MOP Fertilizer (kg/palm/yr)</div>
            <div class="matrix-middle-row">
                <div class="matrix-y-label">AS Fertilizer (kg/palm/yr)</div>
                <div class="matrix-table-wrapper">
                    <table class="matrix-table">
                        <thead>
                            <tr><th>AS \\ KCl</th>${[0,1,2,3,4,5,6,7,8].map(k => `<th data-col-header="${k}">${k}</th>`).join('')}</tr>
                        </thead>
                        <tbody>`;

        for (let a = 0; a <= 8; a++) {
            html += `<tr><td class="row-header" data-row-header="${a}">${a}</td>`;
            for (let k = 0; k <= 8; k++) {
                const val = grid[a][k];
                const isP = (a === P.as && k === P.kcl);
                const isM = (a === M.as && k === M.kcl);
                const isSel = (a === st.selectedAS && k === st.selectedKCl);

                let style = 'cursor:pointer;position:relative;';
                if (isSel) style += 'background:#2563eb;color:#fff;font-weight:800;';
                else if (isP) style += 'background:#dcfce7;color:#14532d;font-weight:800;outline:2px solid #16a34a;outline-offset:-2px;';
                else if (isM) style += 'background:#f3e8ff;color:#5b21b6;font-weight:800;outline:2px solid #7c3aed;outline-offset:-2px;';

                const badge = (isP && isM) ? '<sup style="font-size:9px;margin-left:2px;">P,M</sup>'
                            : isP ? '<sup style="font-size:9px;margin-left:2px;">P</sup>'
                            : isM ? '<sup style="font-size:9px;margin-left:2px;">M</sup>' : '';

                const disp = isProfit ? `RM ${Math.round(val)}` : val.toFixed(1);
                html += `<td class="cell-item" style="${style}" data-a="${a}" data-k="${k}" onclick="selectFixedOpensCell(${a}, ${k})">${disp}${badge}</td>`;
            }
            html += `</tr>`;
        }
        html += `</tbody></table></div></div></div>`;
        container.innerHTML = html;
    }

    function renderIntegrated6Tab() {
        const st = window.fixedOpensState;
        const container = document.getElementById('crr-table-container');
        if (!container || !st.integrated6) return;

        const rows = st.integrated6.rows;
        const html = `
            <div style="font-size:12px;color:#334155;margin-bottom:8px;">
                <strong>Integrated Annual Prescription (kg product/palm/yr &amp; kg/ha/yr at ${st.density} palms/ha):</strong>
                N &amp; K start from <b>OPENS (${st.series})</b> + Satellite Deficit Adj; P &amp; Mg start from <b>PORIM/Foster</b> + 5-Tier Satellite Adj; B &amp; Ca use Satellite Threshold Tiers.
            </div>
            <table style="width:100%;border-collapse:collapse;font-size:12.5px;text-align:center;border:1px solid #cbd5e1;">
                <thead>
                    <tr style="background:#0b3d2e;color:#fff;">
                        <th style="padding:7px;border:1px solid #cbd5e1;text-align:left;">Element</th>
                        <th style="padding:7px;border:1px solid #cbd5e1;">Satellite Leaf</th>
                        <th style="padding:7px;border:1px solid #cbd5e1;">Target</th>
                        <th style="padding:7px;border:1px solid #cbd5e1;">Status</th>
                        <th style="padding:7px;border:1px solid #cbd5e1;">Baseline<br>(kg/palm)</th>
                        <th style="padding:7px;border:1px solid #cbd5e1;">Sat Adj<br>(kg/palm)</th>
                        <th style="padding:7px;border:1px solid #cbd5e1;background:#14532d;">Final<br>(kg/palm/yr)</th>
                        <th style="padding:7px;border:1px solid #cbd5e1;background:#14532d;">Final<br>(kg/ha/yr)</th>
                        <th style="padding:7px;border:1px solid #cbd5e1;text-align:left;">Commercial Product</th>
                    </tr>
                </thead>
                <tbody>
                    ${rows.map(r => `
                        <tr style="border-bottom:1px solid #e2e8f0;background:#fff;">
                            <td style="padding:6px 7px;border:1px solid #cbd5e1;text-align:left;font-weight:700;color:#0f172a;">${r.element}</td>
                            <td style="padding:6px 7px;border:1px solid #cbd5e1;font-weight:600;">${r.satStr}</td>
                            <td style="padding:6px 7px;border:1px solid #cbd5e1;color:#475569;">${r.targetStr}</td>
                            <td style="padding:6px 7px;border:1px solid #cbd5e1;font-size:11.5px;color:${r.status.includes('Deficient') ? '#991b1b' : '#166534'};font-weight:600;">${r.status}</td>
                            <td style="padding:6px 7px;border:1px solid #cbd5e1;">${r.baseline.toFixed(2)}</td>
                            <td style="padding:6px 7px;border:1px solid #cbd5e1;color:${r.adj > 0 ? '#b91c1c' : r.adj < 0 ? '#1d4ed8' : '#475569'};font-weight:700;">${r.adj >= 0 ? '+' : ''}${r.adj.toFixed(2)}</td>
                            <td style="padding:6px 7px;border:1px solid #cbd5e1;background:#f0fdf4;font-weight:800;color:#14532d;">${r.finalPalm.toFixed(2)}</td>
                            <td style="padding:6px 7px;border:1px solid #cbd5e1;background:#f0fdf4;font-weight:700;color:#14532d;">${r.finalHa.toFixed(1)}</td>
                            <td style="padding:6px 7px;border:1px solid #cbd5e1;text-align:left;font-size:11.5px;color:#334155;">${r.product}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        `;
        container.innerHTML = html;
    }

    function updateSelectedCellLabel() {
        const st = window.fixedOpensState;
        const lbl = document.getElementById('selected-cell-lbl');
        if (!lbl) return;
        const nRow = st.integrated6.rows.find(r => r.key === 'N');
        const kRow = st.integrated6.rows.find(r => r.key === 'K');
        if (st.mode === 'mature') {
            lbl.innerHTML = `Selected OPENS Cell: <b>AS = ${st.selectedAS} kg/palm, KCl = ${st.selectedKCl} kg/palm</b> `
                + `(Yield: <b>${st.selectedYield.toFixed(1)} t/ha/yr</b>, Net Profit: <b>RM ${Math.round(st.selectedProfit)}/ha/yr</b>) `
                + `&nbsp;|&nbsp; After Satellite Adj: <b style="color:#15803d;">AS = ${nRow.finalPalm.toFixed(2)} kg, KCl = ${kRow.finalPalm.toFixed(2)} kg</b>`;
        } else {
            lbl.innerHTML = `Immature Schedule (Year ${st.age}): <b>AS = ${st.selectedAS} kg/palm, KCl = ${st.selectedKCl} kg/palm</b> `
                + `&nbsp;|&nbsp; After Satellite Adj: <b style="color:#15803d;">AS = ${nRow.finalPalm.toFixed(2)} kg, KCl = ${kRow.finalPalm.toFixed(2)} kg</b>`;
        }
    }

    window.selectFixedOpensCell = function (a, k) {
        const st = window.fixedOpensState;
        if (!st.econ) return;
        st.selectedAS = a;
        st.selectedKCl = k;
        st.selectedYield = st.econ.grid[a][k];
        st.selectedProfit = st.econ.profit[a][k];
        st.maturePMg = OPENS.matureP_Mg({
            series: st.series, age: st.age, leafMgDeficient: st.leafMgDeficient, kclRate: k
        });
        st.integrated6 = computeIntegratedSixNutrients(st);

        render9x9Grid('yield');
        render9x9Grid('rev');
        renderIntegrated6Tab();
        updateSelectedCellLabel();
    };

    window.switchFixedOutputTab = function (tab, btnEl) {
        document.querySelectorAll('#modal-eds-output .output-tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('#modal-eds-output .output-tab-panel').forEach(p => p.classList.remove('active'));
        if (btnEl) btnEl.classList.add('active');
        const panel = document.getElementById(`panel-${tab}`);
        if (panel) panel.classList.add('active');
    };

    /* ========================================================================
     * 4. Auto-Detect Soil Series from Selected Estate / Block + Hook Dialogs
     * ======================================================================== */
    function autoDetectSeriesForModal(soilType) {
        const rawSeries = ((document.getElementById('identified-soil-series-val') || {}).textContent || '').trim();
        const rawType   = ((document.getElementById('identified-soil-type-val') || {}).textContent || '').trim();
        const combined  = (rawSeries + ' ' + rawType).toLowerCase();

        const isInland   = (soilType === 'Inland');
        const candidates = isInland ? OPENS.SEDENTARY : OPENS.ALLUVIAL;
        const defaultSer = isInland ? 'Rengam' : 'Selangor';
        const selectEl   = document.getElementById(isInland ? 'inland-series' : 'alluvial-series');
        const noteEl     = document.getElementById(isInland ? 'inland-series-autodetect' : 'alluvial-series-autodetect');
        if (!selectEl) return;

        let matched = null;
        for (const s of candidates) {
            if (combined.includes(s.toLowerCase())) {
                matched = s;
                break;
            }
        }

        if (matched) {
            selectEl.value = matched;
            if (noteEl) {
                noteEl.style.color = '#15803d';
                noteEl.textContent = `✓ Auto-detected from estate map: ${matched} (exact PORIM match)`;
            }
        } else if (rawSeries && rawSeries !== '--') {
            selectEl.value = defaultSer;
            if (noteEl) {
                noteEl.style.color = '#b45309';
                noteEl.textContent = `Estate soil: "${rawSeries}" → mapped to closest PORIM reference: ${defaultSer} (change if needed)`;
            }
        } else {
            selectEl.value = defaultSer;
            if (noteEl) {
                noteEl.style.color = '#475569';
                noteEl.textContent = `Select an estate/block on the map to auto-detect, or pick a series manually.`;
            }
        }
    }

    const origOpenInland = window.openEdsInlandDialog;
    window.openEdsInlandDialog = function () {
        if (typeof origOpenInland === 'function') origOpenInland();
        autoDetectSeriesForModal('Inland');
    };

    const origOpenAlluvial = window.openEdsAlluvialDialog;
    window.openEdsAlluvialDialog = function () {
        if (typeof origOpenAlluvial === 'function') origOpenAlluvial();
        autoDetectSeriesForModal('Alluvial');
    };

    /* ========================================================================
     * 5. Hook global functions so existing buttons call Fixed OPENS
     * ======================================================================== */
    window.calculateEDSInland = function () { runFixedOpens('Inland'); };
    window.calculateEDSAlluvial = function () { runFixedOpens('Alluvial'); };

    const origApply = window.applySelectedTreatment;
    window.applySelectedTreatment = function () {
        const st = window.fixedOpensState;
        const nRow = st.integrated6 ? st.integrated6.rows.find(r => r.key === 'N') : null;
        const kRow = st.integrated6 ? st.integrated6.rows.find(r => r.key === 'K') : null;

        if (typeof reportData !== 'undefined') {
            reportData.soilType   = st.soilType;
            reportData.soilSeries = st.series;
            reportData.nRate      = nRow ? nRow.finalPalm : st.selectedAS;
            reportData.kRate      = kRow ? kRow.finalPalm : st.selectedKCl;
            reportData.yieldVal   = st.selectedYield;
            reportData.revenueVal = st.selectedProfit;
            reportData.crrVal     = (st.econ && st.econ.crr[st.selectedAS] && st.econ.crr[st.selectedAS][st.selectedKCl]) || 0;
            reportData.blockName  = (typeof selectedBlock !== 'undefined' && selectedBlock) ? selectedBlock : 'Selected Block';
        }
        if (typeof closeEdsDialogs === 'function') closeEdsDialogs();
        alert(
            `Fixed OPENS (PORIM Tech. 13) + Satellite Treatment Applied!\n` +
            `Soil Series: ${st.series} (${st.soilType}, Age ${st.age} yrs)\n` +
            `OPENS Baseline: AS=${st.selectedAS} kg, KCl=${st.selectedKCl} kg/palm\n` +
            `Final (with Satellite Adj): AS=${(nRow ? nRow.finalPalm : st.selectedAS).toFixed(2)} kg, KCl=${(kRow ? kRow.finalPalm : st.selectedKCl).toFixed(2)} kg/palm\n` +
            `Predicted Yield: ${st.selectedYield.toFixed(1)} t/ha/yr | Net Profit: RM ${Math.round(st.selectedProfit)}/ha/yr`
        );
    };

    // Initialize DOM upgrades once ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', upgradeModalsDOM);
    } else {
        upgradeModalsDOM();
    }
})();
