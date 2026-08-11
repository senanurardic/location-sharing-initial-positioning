/* ============================================================================
 * LOCATION-SHARING SOCIAL DISCONNECTION PARADIGM
 * Condition: Independent Movement (IM)
 * Calibration: Package A — pedestrian pace, zoom 18, Ankara (Kizilay)
 *
 * Everything below the CONDITION BLOCK is IDENTICAL across the three repos.
 * To change a condition, edit ONLY the CONDITION BLOCK.
 *
 * Design constraints enforced by this file (verified by verify.js):
 *   - Walking speed 1.5 m/s (5.4 km/h) in every condition, at every moment.
 *   - Total scheduled path length 64.5 m per agent in every condition.
 *   - Total walking time 43 s per agent in every condition.
 *   - Conditions differ ONLY in trajectory geometry and in the relative
 *     timing of the two agents' movements, never in speed or distance.
 * ========================================================================== */

/* ==========================================================================
 * CONDITION BLOCK — the only part that differs between the three repos
 * ========================================================================== */
const CONDITION = "IM";
const CONDITION_LABEL = "Independent Movement";

// Movement schedule. Each segment is {d: seconds, b: bearing in degrees}.
// b === null means the agent stands still (holds position).
// Distance walked in a segment = WALK_SPEED_MPS * d. Speed is never varied.
// Phase 3 (14-42 s): G walks a triangular loop, M walks a square loop. Different
// path shapes, different bearings, holds at different moments. Neither agent ever
// moves toward the other: G-M separation never falls below its 90.0 m start value.
// Phase 4 (42-64 s): the same principle at a smaller scale, again asynchronous.
const SCHEDULE_G = [
    // Phase 3 - triangular loop (bearings 240 / 0 / 120), holds after legs 1 and 2
    { d: 8, b: 240 }, { d: 2, b: null }, { d: 8, b: 0 }, { d: 2, b: null }, { d: 8, b: 120 },
    // Phase 4 - triangular loop (300 / 60 / 180), hold after leg 1
    { d: 6.333, b: 300 }, { d: 3, b: null }, { d: 6.333, b: 60 }, { d: 6.334, b: 180 }
];
const SCHEDULE_M = [
    // Phase 3 - square loop (320 / 50 / 140 / 230), holds at the start and after leg 3
    { d: 2, b: null }, { d: 6, b: 320 }, { d: 6, b: 50 }, { d: 6, b: 140 }, { d: 2, b: null }, { d: 6, b: 230 },
    // Phase 4 - square loop (5 / 95 / 185 / 275), hold before the last leg
    { d: 4.75, b: 5 }, { d: 4.75, b: 95 }, { d: 3, b: null }, { d: 4.75, b: 185 }, { d: 4.75, b: 275 }
];
/* ======================= END OF CONDITION BLOCK ========================== */


/* ==========================================================================
 * SHARED GEOMETRY AND TIMING (identical in all three conditions)
 * ========================================================================== */
const MAP_CENTER = [32.85400, 39.91950];   // Kizilay, Ankara
const MAP_ZOOM   = 18.0;                   // locked (min = max = 18.0)

const WALK_SPEED_MPS = 1.5;                // 5.4 km/h — normal walking pace

// Phase durations (ms). Total map sequence = 64 s + 1 s final hold = 65 s.
const T_BASELINE = 10000;   //  0 - 10 s   idle GPS jitter
const T_PAUSE    =  4000;   // 10 - 14 s   both agents stationary
const T_PHASE3   = 28000;   // 14 - 42 s   condition-defining movement (24 s walking + 4 s holds)
const T_PHASE4   = 22000;   // 42 - 64 s   condition-defining movement (19 s walking + 3 s holds)
const TOTAL_ANIMATION_DURATION = T_BASELINE + T_PAUSE + T_PHASE3 + T_PHASE4; // 64000
const FINAL_HOLD_DURATION = 1000;

const EARTH_RADIUS_M = 6378137;

// Actor start positions, all derived from a single hub point so that the
// geometry is identical across conditions by construction.
function offsetMeters(origin, bearingDeg, meters) {
    const b = bearingDeg * Math.PI / 180;
    const dNorth = meters * Math.cos(b);
    const dEast  = meters * Math.sin(b);
    const dLat = (dNorth / EARTH_RADIUS_M) * 180 / Math.PI;
    const dLng = (dEast / (EARTH_RADIUS_M * Math.cos(origin[1] * Math.PI / 180))) * 180 / Math.PI;
    return [origin[0] + dLng, origin[1] + dLat];
}

const HUB = offsetMeters(MAP_CENTER, 0, 40);          // midpoint of the G-M axis
const START_G = offsetMeters(HUB, 255, 45);           // 45 m WSW of hub
const START_M = offsetMeters(HUB,  75, 45);           // 45 m ENE of hub  -> G-M = 90.0 m
const START_U = offsetMeters(HUB, 190, 105);          // participant, static

const positions = { leftNode: START_G, rightNode: START_M, mainNode: START_U };

const people = [
    { id: "leftNode",  markerType: "grey-letter-dot", initial: "G" },
    { id: "rightNode", markerType: "grey-letter-dot", initial: "M" },
    { id: "mainNode",  markerType: "blue-pulse-dot" }
];

/* ==========================================================================
 * TRAJECTORY ENGINE
 * Converts a segment schedule into timed waypoints, then interpolates.
 * Speed and distance are SPECIFIED here, not emergent from trig functions.
 * ========================================================================== */
function buildWaypoints(startPos, segments) {
    let pos = startPos, t = 0;
    const keys = [{ t: 0, pos: pos }];
    for (const seg of segments) {
        t += seg.d * 1000;
        if (seg.b !== null) pos = offsetMeters(pos, seg.b, WALK_SPEED_MPS * seg.d);
        keys.push({ t: t, pos: pos });
    }
    return keys;
}

function positionAt(keys, tMs) {
    if (tMs <= 0) return keys[0].pos;
    for (let i = 1; i < keys.length; i++) {
        if (tMs <= keys[i].t) {
            const a = keys[i - 1], b = keys[i];
            const f = (tMs - a.t) / (b.t - a.t);
            return [a.pos[0] + (b.pos[0] - a.pos[0]) * f,
                    a.pos[1] + (b.pos[1] - a.pos[1]) * f];
        }
    }
    return keys[keys.length - 1].pos;
}

// Deterministic GPS jitter. Two sine components per axis with agent-specific
// frequencies and phases, so G and M are never correlated. Deterministic (not
// Math.random) so the sequence is identical for every participant.
const JITTER = {
    G: { fx1: 0.31, px1: 0.00, fx2: 0.53, px2: 1.70, fy1: 0.24, py1: 2.20, fy2: 0.47, py2: 0.40 },
    M: { fx1: 0.27, px1: 2.40, fx2: 0.61, px2: 0.90, fy1: 0.35, py1: 1.10, fy2: 0.19, py2: 2.90 }
};
function jitterMeters(who, tSec, amplitude) {
    const j = JITTER[who];
    const dx = (Math.sin(tSec * j.fx1 + j.px1) * 0.6 + Math.sin(tSec * j.fx2 + j.px2) * 0.4) * amplitude;
    const dy = (Math.sin(tSec * j.fy1 + j.py1) * 0.6 + Math.sin(tSec * j.fy2 + j.py2) * 0.4) * amplitude;
    return [dx, dy];
}
const JITTER_IDLE_M = 2.0;   // during baseline and pause
const JITTER_MOVE_M = 0.7;   // while walking, so paths are not perfectly straight
const JITTER_RAMP_MS = 2000; // amplitude is eased between the two, never stepped:
                             // a step would teleport the marker and register as a
                             // large instantaneous speed spike.
function jitterAmplitude(elapsedMs) {
    const moveStart = T_BASELINE + T_PAUSE;
    const a = moveStart - JITTER_RAMP_MS / 2, b = moveStart + JITTER_RAMP_MS / 2;
    if (elapsedMs <= a) return JITTER_IDLE_M;
    if (elapsedMs >= b) return JITTER_MOVE_M;
    const ease = 0.5 - 0.5 * Math.cos(Math.PI * (elapsedMs - a) / JITTER_RAMP_MS);
    return JITTER_IDLE_M + (JITTER_MOVE_M - JITTER_IDLE_M) * ease;
}

const WAYPOINTS_G = buildWaypoints(START_G, SCHEDULE_G);
const WAYPOINTS_M = buildWaypoints(START_M, SCHEDULE_M);

function agentPosition(who, elapsedMs) {
    const keys = (who === "G") ? WAYPOINTS_G : WAYPOINTS_M;
    const moveStart = T_BASELINE + T_PAUSE;
    const base = (elapsedMs < moveStart)
        ? keys[0].pos
        : positionAt(keys, elapsedMs - moveStart);
    const j = jitterMeters(who, elapsedMs / 1000, jitterAmplitude(elapsedMs));
    let p = offsetMeters(base, 90, j[0]);   // east component
    p = offsetMeters(p, 0, j[1]);           // north component
    return p;
}

/* ==========================================================================
 * BROWSER RUNTIME
 * Everything below only executes in a browser; the module export at the end
 * lets verify.js load this file in Node to audit the trajectories.
 * ========================================================================== */
let animationStarted = false;
let userNickname = "";
let map = null;
const markerInstances = {};
let startTime = null;

function createMarkerElement(person) {
    const clusterEl = document.createElement("div");
    clusterEl.className = "marker-cluster";
    const agentEl = document.createElement("div");
    agentEl.className = "agent-node";

    if (person.markerType === "blue-pulse-dot") {
        const mapsDotContainer = document.createElement("div");
        mapsDotContainer.className = "google-maps-dot-container";
        const breathingPulse = document.createElement("div");
        breathingPulse.className = "google-maps-pulse";
        const solidCore = document.createElement("div");
        solidCore.className = "google-maps-core";
        mapsDotContainer.appendChild(breathingPulse);
        mapsDotContainer.appendChild(solidCore);
        agentEl.appendChild(mapsDotContainer);
        const labelEl = document.createElement("div");
        labelEl.className = "agent-label";
        labelEl.textContent = userNickname || "Kullanıcı";
        agentEl.appendChild(labelEl);
        agentEl.setAttribute("role", "img");
        agentEl.setAttribute("aria-label", (userNickname || "Kullanıcı") + " konumu, harita üzerinde");
    } else if (person.markerType === "grey-letter-dot") {
        const greyDot = document.createElement("div");
        greyDot.className = "experimental-grey-letter-dot";
        greyDot.textContent = person.initial;
        agentEl.appendChild(greyDot);
        agentEl.setAttribute("role", "img");
        agentEl.setAttribute("aria-label", "Katılımcı " + person.initial + " konumu, harita üzerinde");
    }
    clusterEl.appendChild(agentEl);
    return clusterEl;
}

function initMarkers() {
    if (!map) return;
    people.forEach(person => {
        const marker = new maplibregl.Marker({ element: createMarkerElement(person), anchor: "center" })
            .setLngLat(positions[person.id])
            .addTo(map);
        markerInstances[person.id] = marker;
    });
}

function animateNodes(timestamp) {
    if (!animationStarted) return;
    if (!startTime) startTime = timestamp;
    const elapsed = timestamp - startTime;

    const g = agentPosition("G", elapsed);
    const m = agentPosition("M", elapsed);

    if (markerInstances["leftNode"])  markerInstances["leftNode"].setLngLat(g);
    if (markerInstances["rightNode"]) markerInstances["rightNode"].setLngLat(m);
    // The participant's own marker (mainNode) never moves.

    if (elapsed < TOTAL_ANIMATION_DURATION) {
        requestAnimationFrame(animateNodes);
    } else {
        setTimeout(() => sendCompletionSignal("normal"), FINAL_HOLD_DURATION);
    }
}

/* ==========================================================================
 * QUALTRICS HANDSHAKE
 * The payload carries technical information only. The participant's nickname
 * is NEVER transmitted: it exists only in the browser for the duration of the
 * session, consistent with the instruction that only the participant sees it.
 * ========================================================================== */
const SESSION_ID = "sess_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9);
let qualtricsAckReceived = false;
let hasSentCompletion = false;
let handshakeIntervalId = null;
let animationStartWallClock = null;

function buildPayload(reason) {
    return {
        type: "MAP_ANIMATION_COMPLETE",
        condition: CONDITION,                     // "IM" | "SJ" | "SJC"
        sessionId: SESSION_ID,
        status: (reason === "normal") ? "complete" : "incomplete",
        reason: reason,                           // normal | timeout | map-load-failed | manual-fallback
        elapsedMs: animationStartWallClock ? (Date.now() - animationStartWallClock) : null,
        timestamp: Date.now()
    };
}

function sendCompletionSignal(reason) {
    if (hasSentCompletion) return;
    hasSentCompletion = true;
    const payload = buildPayload(reason);

    let attempts = 0;
    const MAX_ATTEMPTS = 15;   // ~6 s of retries at 400 ms
    handshakeIntervalId = setInterval(() => {
        attempts++;
        try {
            if (window.parent) window.parent.postMessage(payload, "*");
        } catch (e) {
            console.warn("postMessage failed:", e);
        }
        if (qualtricsAckReceived || attempts >= MAX_ATTEMPTS) {
            clearInterval(handshakeIntervalId);
            if (!qualtricsAckReceived) {
                console.warn("No acknowledgment from Qualtrics; showing manual continue button.");
                showManualContinueFallback();
            }
        }
    }, 400);
}

function showManualContinueFallback() {
    if (document.getElementById("manual-continue-fallback")) return;
    const wrap = document.createElement("div");
    wrap.id = "manual-continue-fallback";
    wrap.setAttribute("role", "alert");
    wrap.style.cssText = "position:fixed;bottom:20px;left:50%;transform:translateX(-50%);" +
        "background:#fff;border:1px solid #ccc;border-radius:8px;padding:14px 18px;" +
        "box-shadow:0 2px 10px rgba(0,0,0,0.15);z-index:9999;text-align:center;font-family:sans-serif;";
    wrap.innerHTML = '<p style="margin:0 0 10px 0;">Bu bölüm tamamlandı. Devam etmek için lütfen aşağıdaki butona tıklayın.</p>';
    const btn = document.createElement("button");
    btn.textContent = "Devam Et";
    btn.setAttribute("aria-label", "Ankete devam et");
    btn.style.cssText = "padding:8px 20px;border:none;border-radius:6px;background:#2b6cb0;color:#fff;font-size:15px;cursor:pointer;";
    btn.addEventListener("click", () => {
        try {
            if (window.parent) window.parent.postMessage(buildPayload("manual-fallback"), "*");
        } catch (e) { /* ignore */ }
        wrap.remove();
    });
    wrap.appendChild(btn);
    document.body.appendChild(wrap);
}

/* ==========================================================================
 * TIMEOUTS
 * Two independent caps. The global cap is generous because nickname entry is
 * self-paced; the animation cap is tight because it starts only once the map
 * sequence begins.
 * ========================================================================== */
const GLOBAL_TIMEOUT_MS = 240 * 1000;
const ANIMATION_TIMEOUT_MS = TOTAL_ANIMATION_DURATION + FINAL_HOLD_DURATION + 15000; // 80 s

/* ==========================================================================
 * ONBOARDING FLOW
 * ========================================================================== */
function bootstrap() {
    window.addEventListener("message", (event) => {
        if (event.data && event.data.type === "MAP_ANIMATION_ACK" && event.data.sessionId === SESSION_ID) {
            qualtricsAckReceived = true;
        }
    });

    setTimeout(() => {
        if (!hasSentCompletion) {
            console.warn("Global maximum duration exceeded; auto-advancing.");
            sendCompletionSignal("timeout");
        }
    }, GLOBAL_TIMEOUT_MS);

    const flowScreen    = document.getElementById("experiment-flow-screen");
    const stepConnecting = document.getElementById("step-connecting");
    const stepWaiting    = document.getElementById("step-waiting");
    const stepJoined     = document.getElementById("step-joined");
    const stepNickname   = document.getElementById("step-nickname");
    const nicknameInput  = document.getElementById("nickname-input");
    const submitBtn      = document.getElementById("submit-btn");

    function startExperimentFlow() {
        setTimeout(() => {
            if (stepConnecting) stepConnecting.classList.add("hidden");
            if (stepWaiting) stepWaiting.classList.remove("hidden");
            setTimeout(() => {
                if (stepWaiting) stepWaiting.classList.add("hidden");
                if (stepJoined) stepJoined.classList.remove("hidden");
                setTimeout(() => {
                    if (stepJoined) stepJoined.classList.add("hidden");
                    if (stepNickname) stepNickname.classList.remove("hidden");
                    if (nicknameInput) nicknameInput.focus();
                }, 3000);
            }, 5000);
        }, 3000);
    }

    function beginAnimation() {
        animationStarted = true;
        animationStartWallClock = Date.now();
        setTimeout(() => {
            if (!hasSentCompletion) {
                console.warn("Animation did not complete in time; auto-advancing.");
                sendCompletionSignal("timeout");
            }
        }, ANIMATION_TIMEOUT_MS);
        requestAnimationFrame(animateNodes);
    }

    function handleLoginSubmit() {
        const val = nicknameInput ? nicknameInput.value.trim() : "Katılımcı";
        if (val === "") { alert("Lütfen geçerli bir takma ad girin."); return; }
        userNickname = val;
        if (flowScreen) {
            flowScreen.style.opacity = "0";
            flowScreen.style.transform = "scale(0.95)";
        }
        setTimeout(() => {
            if (flowScreen) flowScreen.style.display = "none";
            initMarkers();
            beginAnimation();
        }, 500);
    }

    if (submitBtn) {
        submitBtn.addEventListener("click", handleLoginSubmit);
        submitBtn.setAttribute("aria-label", "Takma adı gönder ve devam et");
    }
    if (nicknameInput) {
        nicknameInput.setAttribute("aria-label", "Takma adınızı girin");
        nicknameInput.addEventListener("keypress", (e) => { if (e.key === "Enter") handleLoginSubmit(); });
    }

    /* ----------------------------------------------------------------------
     * MAP LOAD FALLBACK
     * -------------------------------------------------------------------- */
    let mapHasLoaded = false;
    let mapLoadFallbackTriggered = false;

    function showMapLoadFallback() {
        if (mapLoadFallbackTriggered) return;
        mapLoadFallbackTriggered = true;

        const mapContainer = document.getElementById("map");
        if (mapContainer) mapContainer.style.visibility = "hidden";

        const fallback = document.createElement("div");
        fallback.id = "map-load-fallback";
        fallback.setAttribute("role", "alert");
        fallback.setAttribute("aria-live", "assertive");
        fallback.style.cssText = "position:fixed;top:0;left:0;width:100%;height:100%;" +
            "display:flex;align-items:center;justify-content:center;background:#f7f7f7;" +
            "font-family:sans-serif;text-align:center;padding:24px;box-sizing:border-box;z-index:5000;";
        fallback.innerHTML =
            '<div style="max-width:420px;">' +
            '<p style="font-size:17px;color:#333;margin-bottom:8px;">Harita şu anda yüklenemedi.</p>' +
            '<p style="font-size:14px;color:#666;">Bağlantınız kontrol ediliyor, lütfen bekleyiniz. Bu ekran otomatik olarak ilerleyecektir.</p>' +
            "</div>";
        document.body.appendChild(fallback);

        if (!animationStarted) {
            animationStarted = true;
            animationStartWallClock = Date.now();
            setTimeout(() => sendCompletionSignal("map-load-failed"),
                       TOTAL_ANIMATION_DURATION + FINAL_HOLD_DURATION);
        }
    }

    startExperimentFlow();

    const MAP_LOAD_TIMEOUT_MS = 8000;
    let mapLoadTimeoutId = null;

    try {
        if (typeof maplibregl !== "undefined") {
            map = new maplibregl.Map({
                container: "map",
                style: "https://tiles.openfreemap.org/styles/liberty",
                center: MAP_CENTER,
                zoom: MAP_ZOOM,
                minZoom: MAP_ZOOM,
                maxZoom: MAP_ZOOM,
                dragPan: false, doubleClickZoom: false, boxZoom: false,
                keyboard: false, touchZoomRotate: false,
                pixelRatio: window.devicePixelRatio || 2
            });

            mapLoadTimeoutId = setTimeout(() => {
                if (!mapHasLoaded) {
                    console.warn("Map did not load within the allotted time.");
                    showMapLoadFallback();
                }
            }, MAP_LOAD_TIMEOUT_MS);

            map.on("load", () => {
                mapHasLoaded = true;
                if (mapLoadTimeoutId) clearTimeout(mapLoadTimeoutId);
                map.getCanvas().style.filter = "grayscale(0.6) contrast(1.1) brightness(0.95) hue-rotate(25deg)";
            });

            map.on("error", (e) => {
                console.error("Map error event:", e);
                if (!mapHasLoaded) showMapLoadFallback();
            });
        } else {
            console.warn("MapLibre CDN library failed to load.");
            showMapLoadFallback();
        }
    } catch (error) {
        console.error("Map initialization failed:", error);
        showMapLoadFallback();
    }
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
    bootstrap();
}

/* Exported for offline auditing by verify.js (ignored by the browser). */
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        CONDITION, CONDITION_LABEL, SCHEDULE_G, SCHEDULE_M,
        START_G, START_M, START_U, MAP_CENTER, MAP_ZOOM, WALK_SPEED_MPS,
        T_BASELINE, T_PAUSE, T_PHASE3, T_PHASE4, TOTAL_ANIMATION_DURATION,
        agentPosition, offsetMeters
    };
}