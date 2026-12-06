import { useEffect, useRef, useState } from "react";

// Live in-app camera. There is no gallery or file picker, so the photo has to be taken now.
export default function LiveCamera({ onCapture, onCancel, maxSize = 800 }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("Live camera is not available here. Open the site over HTTPS in Chrome or Safari.");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const v = videoRef.current;
        v.srcObject = stream;
        await v.play();
        setReady(true);
      } catch {
        if (!cancelled) setError("Camera access was denied or no camera was found. Allow camera access and try again.");
      }
    })();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const snap = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const scale = Math.min(1, maxSize / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(v.videoWidth * scale);
    c.height = Math.round(v.videoHeight * scale);
    c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
    onCapture({ dataUrl: c.toDataURL("image/jpeg", 0.6), capturedAt: Date.now() });
  };

  return (
    <div style={{ marginTop: 8 }}>
      {error ? (
        <p style={{ color: "#dc2626", fontSize: 14 }}>{error}</p>
      ) : (
        <video
          ref={videoRef}
          playsInline
          muted
          style={{ width: "100%", maxHeight: 360, background: "#000", borderRadius: 10, objectFit: "cover" }}
        />
      )}
      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
        <button
          type="button"
          onClick={snap}
          disabled={!ready}
          style={{ padding: "10px 18px", background: ready ? "#2563eb" : "#9ca3af", color: "#fff", border: 0, borderRadius: 10, cursor: ready ? "pointer" : "default" }}
        >
          Take photo
        </button>
        <button
          type="button"
          onClick={onCancel}
          style={{ padding: "10px 18px", background: "#f9fafb", border: "1px solid #d1d5db", borderRadius: 10, cursor: "pointer" }}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
