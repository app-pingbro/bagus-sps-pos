import { useEffect, useRef, useState } from 'react';
import { Modal } from '../../components/ui';

export function Scanner({ onClose, onCode }: { onClose: () => void; onCode: (c: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [msg, setMsg] = useState('Arahkan kamera ke barcode.');
  const [code, setCode] = useState('');
  useEffect(() => {
    let stop = false, stream: MediaStream | undefined;
    (async () => {
      const Detector = (window as any).BarcodeDetector;
      if (!Detector) return setMsg('Browser ini belum mendukung pindai kamera. Pakai scanner barcode USB/Bluetooth atau ketik kodenya.');
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (stop) return stream.getTracks().forEach((t) => t.stop());
        video.current!.srcObject = stream; await video.current!.play();
        const d = new Detector();
        while (!stop) {
          const found = await d.detect(video.current!).catch(() => []);
          if (found[0]) { onCode(found[0].rawValue); break; }
          await new Promise((r) => setTimeout(r, 200));
        }
      } catch { setMsg('Kamera tidak bisa dibuka. Ketik kodenya di bawah.'); }
    })();
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return (
    <Modal title="Scan Barcode" onClose={onClose}>
      <video ref={video} className="scanner" muted playsInline />
      <p className="muted">{msg}</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (code.trim()) onCode(code.trim()); }}>
        <input className="input mono" autoFocus aria-label="Kode barcode" value={code} onChange={(e) => setCode(e.target.value)} /><button className="btn">Cari</button></form>
    </Modal>
  );
}
