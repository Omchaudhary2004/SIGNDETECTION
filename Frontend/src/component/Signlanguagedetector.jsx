import { useState, useRef, useEffect, useCallback } from "react";

// ── CONFIG ───────────────────────────────────────────────────────────────────
const API_URL = "https://shreeShaktiman-signvision-api.hf.space";
const DETECT_INTERVAL_MS = 120;   // send frame every ~120 ms ≈ 8 fps
const CONFIDENCE_THRESHOLD = 0.4;

const CLASSES = [
  "Eat","Hello","Help","I","Rice","Today","Want","Water","What","You"
];

// RGB → CSS
const toCSS = ([r, g, b]) => `rgb(${r},${g},${b})`;
const toAlpha = ([r, g, b], a) => `rgba(${r},${g},${b},${a})`;

// ── MAIN COMPONENT ────────────────────────────────────────────────────────────
export default function SignLanguageDetector() {
  const videoRef  = useRef(null);
  const canvasRef = useRef(null);
  const overlayRef= useRef(null);
  const timerRef  = useRef(null);
  const streamRef = useRef(null);

  const [running,      setRunning]      = useState(false);
  const [loading,      setLoading]      = useState(false);
  const [detections,   setDetections]   = useState([]);
  const [inferenceMs,  setInferenceMs]  = useState(null);
  const [fps,          setFps]          = useState(0);
  const [error,        setError]        = useState(null);
  const [history,      setHistory]      = useState([]);   // last 5 unique labels
  const [threshold,    setThreshold]    = useState(CONFIDENCE_THRESHOLD);
  const [apiOnline,    setApiOnline]    = useState(null);

  const frameCountRef = useRef(0);
  const fpsTimeRef    = useRef(Date.now());

  // ── Health check ──────────────────────────────────────────────────────────
  useEffect(() => {
    fetch(`${API_URL}/health`)
      .then(r => r.ok ? setApiOnline(true) : setApiOnline(false))
      .catch(() => setApiOnline(false));
  }, []);

  // ── Draw detections on overlay canvas ────────────────────────────────────
  const drawDetections = useCallback((dets, vidW, vidH) => {
    const canvas = overlayRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    dets.forEach(({ bbox, color, class_name, confidence }) => {
      const [x1, y1, x2, y2] = bbox;
      const bw = x2 - x1;
      const bh = y2 - y1;
      const css  = toCSS(color);
      const cssA = toAlpha(color, 0.18);

      // Fill
      ctx.fillStyle = cssA;
      ctx.fillRect(x1, y1, bw, bh);

      // Border — glow effect
      ctx.shadowColor = css;
      ctx.shadowBlur  = 12;
      ctx.strokeStyle = css;
      ctx.lineWidth   = 2.5;
      ctx.strokeRect(x1, y1, bw, bh);
      ctx.shadowBlur  = 0;

      // Corner ticks
      const tick = 14;
      ctx.lineWidth = 4;
      [[x1,y1,1,1],[x2,y1,-1,1],[x1,y2,1,-1],[x2,y2,-1,-1]].forEach(
        ([cx,cy,dx,dy]) => {
          ctx.beginPath();
          ctx.moveTo(cx + dx*tick, cy);
          ctx.lineTo(cx, cy);
          ctx.lineTo(cx, cy + dy*tick);
          ctx.stroke();
        }
      );

      // Label background
      const label = `${class_name}  ${(confidence*100).toFixed(0)}%`;
      ctx.font = "bold 13px 'DM Mono', monospace";
      const tw = ctx.measureText(label).width;
      const lh = 22;
      const lx = x1;
      const ly = y1 > lh + 4 ? y1 - lh - 4 : y1 + 4;

      ctx.fillStyle = css;
      ctx.beginPath();
      ctx.roundRect(lx, ly, tw + 16, lh, 4);
      ctx.fill();

      ctx.fillStyle = "#fff";
      ctx.fillText(label, lx + 8, ly + 15);
    });
  }, []);

  // ── Capture + send frame ──────────────────────────────────────────────────
  const sendFrame = useCallback(async () => {
    const video  = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.readyState < 2) return;

    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const base64 = canvas.toDataURL("image/jpeg", 0.7);

    try {
      const res = await fetch(`${API_URL}/detect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: base64, threshold }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      setDetections(data.detections);
      setInferenceMs(data.inference_ms);
      drawDetections(data.detections, data.frame_width, data.frame_height);

      // History — unique class names
      if (data.detections.length > 0) {
        const topLabel = data.detections[0].class_name;
        setHistory(prev => {
          const next = [topLabel, ...prev.filter(l => l !== topLabel)].slice(0, 6);
          return next;
        });
      }

      // FPS
      frameCountRef.current += 1;
      const now = Date.now();
      const elapsed = (now - fpsTimeRef.current) / 1000;
      if (elapsed >= 1) {
        setFps(Math.round(frameCountRef.current / elapsed));
        frameCountRef.current = 0;
        fpsTimeRef.current = now;
      }
    } catch (e) {
      // silently drop single-frame errors
    }
  }, [threshold, drawDetections]);

  // ── Start / Stop ──────────────────────────────────────────────────────────
  const startDetection = async () => {
    setError(null);
    setLoading(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480, facingMode: "user" },
      });
      streamRef.current = stream;
      const video = videoRef.current;
      video.srcObject = stream;
      await video.play();

      // Size canvases to video
      canvasRef.current.width  = video.videoWidth  || 640;
      canvasRef.current.height = video.videoHeight || 480;
      overlayRef.current.width  = video.videoWidth  || 640;
      overlayRef.current.height = video.videoHeight || 480;

      setRunning(true);
      timerRef.current = setInterval(sendFrame, DETECT_INTERVAL_MS);
    } catch (e) {
      setError("Camera access denied or unavailable.");
    } finally {
      setLoading(false);
    }
  };

  const stopDetection = () => {
    clearInterval(timerRef.current);
    const stream = streamRef.current;
    if (stream) stream.getTracks().forEach(t => t.stop());
    const ctx = overlayRef.current?.getContext("2d");
    if (ctx) ctx.clearRect(0, 0, overlayRef.current.width, overlayRef.current.height);
    setRunning(false);
    setDetections([]);
    setInferenceMs(null);
    setFps(0);
  };

  // Keep sendFrame up to date with threshold
  useEffect(() => {
    if (!running) return;
    clearInterval(timerRef.current);
    timerRef.current = setInterval(sendFrame, DETECT_INTERVAL_MS);
    return () => clearInterval(timerRef.current);
  }, [sendFrame, running]);

  useEffect(() => () => stopDetection(), []);

  // ── RENDER ────────────────────────────────────────────────────────────────
  return (
    <div style={S.root}>
      {/* ── CSS injected inline ── */}
      <style>{GLOBAL_CSS}</style>

      {/* ── Header ── */}
      <header style={S.header}>
        <div style={S.headerLeft}>
          <span style={S.logo}>◈</span>
          <div>
            <p style={S.logoTitle}>SignVision</p>
            <p style={S.logoSub}>DETR-powered sign language detection</p>
          </div>
        </div>
        <div style={S.pill(apiOnline)}>
          <span style={S.dot(apiOnline)} />
          {apiOnline === null ? "Checking…" : apiOnline ? "API Online" : "API Offline"}
        </div>
      </header>

      <div style={S.body}>
        {/* ── Left: Camera ── */}
        <div style={S.cameraPane}>
          <div style={S.videoWrap}>
            <video ref={videoRef} style={S.video} muted playsInline />
            <canvas ref={canvasRef} style={{ display: "none" }} />
            <canvas ref={overlayRef} style={S.overlay} />

            {/* Scan line animation when running */}
            {running && <div style={S.scanLine} className="scan-line" />}

            {!running && (
              <div style={S.placeholder}>
                <svg width="56" height="56" viewBox="0 0 24 24" fill="none">
                  <path d="M15 10l4.553-2.277A1 1 0 0121 8.723v6.554a1 1 0 01-1.447.894L15 14M3 8a2 2 0 012-2h10a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V8z"
                    stroke="#5b7fa6" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
                <p style={S.placeholderText}>Camera feed will appear here</p>
              </div>
            )}
          </div>

          {/* Controls */}
          <div style={S.controls}>
            {!running ? (
              <button style={S.btnStart} onClick={startDetection} disabled={loading}>
                {loading ? "Initialising…" : "▶  Start Detection"}
              </button>
            ) : (
              <button style={S.btnStop} onClick={stopDetection}>
                ■  Stop
              </button>
            )}
          </div>

          {error && <p style={S.error}>{error}</p>}

          {/* Threshold slider */}
          <div style={S.sliderRow}>
            <label style={S.sliderLabel}>
              Confidence threshold
              <span style={S.sliderVal}>{(threshold * 100).toFixed(0)}%</span>
            </label>
            <input type="range" min="0.1" max="0.9" step="0.05"
              value={threshold}
              onChange={e => setThreshold(parseFloat(e.target.value))}
              style={S.slider}
            />
          </div>
        </div>

        {/* ── Right: Stats + detections ── */}
        <div style={S.sidePane}>

          {/* Stats bar */}
          <div style={S.statsBar}>
            <Stat label="FPS"     value={running ? fps  : "—"} />
            <Stat label="Latency" value={inferenceMs != null ? `${inferenceMs} ms` : "—"} />
            <Stat label="Signs"   value={running ? detections.length : "—"} />
          </div>

          {/* Live detections */}
          <div style={S.section}>
            <p style={S.sectionTitle}>Live Detections</p>
            {detections.length === 0 ? (
              <p style={S.empty}>{running ? "No signs detected" : "Start detection to begin"}</p>
            ) : (
              <div style={S.detList}>
                {detections.map((d, i) => (
                  <DetCard key={i} det={d} />
                ))}
              </div>
            )}
          </div>

          {/* History */}
          <div style={S.section}>
            <p style={S.sectionTitle}>Recognised Signs</p>
            <div style={S.historyGrid}>
              {CLASSES.map(cls => (
                <span key={cls} style={S.clsBadge(history[0] === cls, history.includes(cls))}>
                  {cls}
                </span>
              ))}
            </div>
          </div>

          {/* Quick phrase */}
          {history.length > 0 && (
            <div style={S.section}>
              <p style={S.sectionTitle}>Recent Sequence</p>
              <p style={S.phrase}>{history.slice().reverse().join(" · ")}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────
function Stat({ label, value }) {
  return (
    <div style={S.statItem}>
      <p style={S.statVal}>{value}</p>
      <p style={S.statLabel}>{label}</p>
    </div>
  );
}

function DetCard({ det }) {
  const { class_name, confidence, color } = det;
  const pct = (confidence * 100).toFixed(1);
  return (
    <div style={S.detCard(color)}>
      <div style={S.detCardInner}>
        <span style={S.detName}>{class_name}</span>
        <span style={S.detConf(color)}>{pct}%</span>
      </div>
      <div style={S.detBar}>
        <div style={S.detBarFill(color, confidence)} />
      </div>
    </div>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────
const S = {
  root: {
    fontFamily: "'DM Mono', 'Fira Code', 'Courier New', monospace",
    background: "#080d14",
    color: "#c8d8e8",
    minHeight: "100vh",
    display: "flex",
    flexDirection: "column",
  },
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "18px 32px",
    borderBottom: "1px solid #1a2535",
    background: "#0a1120",
  },
  headerLeft: { display: "flex", alignItems: "center", gap: 14 },
  logo: { fontSize: 28, color: "#3ab5f5", lineHeight: 1 },
  logoTitle: { margin: 0, fontSize: 17, fontWeight: "700", color: "#e2edf8", letterSpacing: 1 },
  logoSub: { margin: 0, fontSize: 11, color: "#4a6480", letterSpacing: 0.5 },

  pill: (online) => ({
    display: "flex", alignItems: "center", gap: 7,
    padding: "6px 14px", borderRadius: 20,
    background: online ? "#0d2218" : online === false ? "#230d0d" : "#1a1f28",
    border: `1px solid ${online ? "#1e5c3a" : online === false ? "#5c1e1e" : "#2a3545"}`,
    fontSize: 12, color: online ? "#3edb8f" : online === false ? "#db3e3e" : "#6a8099",
  }),
  dot: (online) => ({
    width: 7, height: 7, borderRadius: "50%",
    background: online ? "#3edb8f" : online === false ? "#db3e3e" : "#4a5a6a",
    boxShadow: online ? "0 0 6px #3edb8f" : "none",
  }),

  body: {
    display: "flex",
    flex: 1,
    gap: 0,
    flexWrap: "wrap",
  },

  // Camera pane
  cameraPane: {
    flex: "1 1 480px",
    padding: 24,
    display: "flex",
    flexDirection: "column",
    gap: 16,
    borderRight: "1px solid #1a2535",
  },
  videoWrap: {
    position: "relative",
    borderRadius: 10,
    overflow: "hidden",
    background: "#060c15",
    border: "1px solid #1a2c42",
    aspectRatio: "4/3",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  video: {
    width: "100%", height: "100%",
    objectFit: "cover",
    display: "block",
  },
  overlay: {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    pointerEvents: "none",
  },
  scanLine: {
    position: "absolute",
    left: 0, right: 0,
    height: 2,
    background: "linear-gradient(90deg, transparent, #3ab5f580, transparent)",
    animation: "scanDown 3s linear infinite",
  },
  placeholder: {
    position: "absolute",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 12,
  },
  placeholderText: { margin: 0, fontSize: 13, color: "#3a5070" },

  controls: { display: "flex", gap: 10 },
  btnStart: {
    flex: 1, padding: "12px 0", borderRadius: 8,
    background: "linear-gradient(135deg, #1a6fa8, #0e4a74)",
    border: "1px solid #2980b9",
    color: "#e0f0ff", fontSize: 14, fontWeight: "700",
    cursor: "pointer", letterSpacing: 0.5,
    transition: "opacity 0.15s",
  },
  btnStop: {
    flex: 1, padding: "12px 0", borderRadius: 8,
    background: "linear-gradient(135deg, #7a1a1a, #501010)",
    border: "1px solid #a83232",
    color: "#ffe0e0", fontSize: 14, fontWeight: "700",
    cursor: "pointer", letterSpacing: 0.5,
  },
  error: { margin: 0, fontSize: 12, color: "#e05555", padding: "8px 12px",
           background: "#1c0808", borderRadius: 6, border: "1px solid #5c1a1a" },

  sliderRow: { display: "flex", flexDirection: "column", gap: 6 },
  sliderLabel: {
    fontSize: 12, color: "#6a8099", display: "flex",
    justifyContent: "space-between", letterSpacing: 0.3,
  },
  sliderVal: { color: "#3ab5f5", fontWeight: "700" },
  slider: { width: "100%", accentColor: "#3ab5f5" },

  // Side pane
  sidePane: {
    flex: "0 1 320px",
    padding: "24px 20px",
    display: "flex",
    flexDirection: "column",
    gap: 20,
    overflowY: "auto",
  },

  statsBar: {
    display: "grid", gridTemplateColumns: "repeat(3,1fr)",
    gap: 1, background: "#1a2535", borderRadius: 10, overflow: "hidden",
    border: "1px solid #1a2535",
  },
  statItem: {
    background: "#0c1622", padding: "12px 8px",
    textAlign: "center",
  },
  statVal: { margin: 0, fontSize: 20, fontWeight: "700", color: "#3ab5f5" },
  statLabel: { margin: 0, fontSize: 10, color: "#4a6480", letterSpacing: 1, textTransform: "uppercase" },

  section: {
    background: "#0a1220",
    border: "1px solid #1a2535",
    borderRadius: 10,
    padding: "16px 14px",
  },
  sectionTitle: {
    margin: "0 0 12px", fontSize: 10, letterSpacing: 2,
    textTransform: "uppercase", color: "#4a7aa0", fontWeight: "700",
  },
  empty: { margin: 0, fontSize: 12, color: "#2e4560", fontStyle: "italic" },

  detList: { display: "flex", flexDirection: "column", gap: 8 },
  detCard: (color) => ({
    background: toAlpha(color, 0.06),
    border: `1px solid ${toAlpha(color, 0.25)}`,
    borderRadius: 7, padding: "10px 12px",
    transition: "all 0.2s",
  }),
  detCardInner: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 },
  detName: { fontSize: 13, fontWeight: "700", color: "#d0e4f0" },
  detConf: (color) => ({ fontSize: 12, color: toCSS(color), fontWeight: "700" }),
  detBar: { height: 3, background: "#1a2535", borderRadius: 3, overflow: "hidden" },
  detBarFill: (color, conf) => ({
    height: "100%", width: `${conf * 100}%`,
    background: `linear-gradient(90deg, ${toAlpha(color, 0.5)}, ${toCSS(color)})`,
    borderRadius: 3, transition: "width 0.3s ease",
  }),

  historyGrid: { display: "flex", flexWrap: "wrap", gap: 6 },
  clsBadge: (active, seen) => ({
    padding: "4px 10px", borderRadius: 5, fontSize: 11, fontWeight: "700",
    letterSpacing: 0.5, transition: "all 0.3s",
    background: active ? "#1a4a6a" : seen ? "#132030" : "#0c1520",
    border: `1px solid ${active ? "#3ab5f5" : seen ? "#2a4a65" : "#1a2535"}`,
    color: active ? "#3ab5f5" : seen ? "#5a8ab0" : "#2e4560",
    transform: active ? "scale(1.06)" : "scale(1)",
    boxShadow: active ? "0 0 8px #3ab5f540" : "none",
  }),

  phrase: {
    margin: 0, fontSize: 14, color: "#80b8d8",
    letterSpacing: 1, lineHeight: 1.8, wordBreak: "break-word",
  },
};

const GLOBAL_CSS = `
  @import url('https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&display=swap');
  * { box-sizing: border-box; }
  body { margin: 0; }
  input[type=range] { height: 4px; }
  @keyframes scanDown {
    0%   { top: 0%; }
    100% { top: 100%; }
  }
`;