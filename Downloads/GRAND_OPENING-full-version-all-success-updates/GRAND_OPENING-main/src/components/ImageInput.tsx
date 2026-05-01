'use client';

import { useEffect, useRef, useState } from 'react';
import { uploadMedia } from '@/lib/convexClient';

interface ImageInputProps {
  label: string;
  storeId: string;
  multiple?: boolean;
  aspect?: 'portrait' | 'square';
  onUploaded: (urls: string[]) => void;
}

interface CropState {
  file: File;
  url: string;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function ImageInput({ label, storeId, multiple, aspect = 'portrait', onUploaded }: ImageInputProps) {
  const [queue, setQueue] = useState<File[]>([]);
  const [crop, setCrop] = useState<CropState | null>(null);
  const [zoom, setZoom] = useState(1.08);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0, ox: 0, oy: 0 });
  const [uploading, setUploading] = useState(false);
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const galleryRef = useRef<HTMLInputElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);

  function openCrop(files: File[]) {
    const images = files.filter((file) => file.type.startsWith('image/'));
    if (!images.length) return;
    const [first, ...rest] = images;
    setQueue(rest);
    setCrop({ file: first, url: URL.createObjectURL(first) });
    setZoom(1.08);
    setOffset({ x: 0, y: 0 });
  }

  function handleFiles(files: FileList | null) {
    if (!files?.length) return;
    openCrop(Array.from(files));
  }

  function closeCrop() {
    if (crop) URL.revokeObjectURL(crop.url);
    setCrop(null);
    setQueue([]);
    setUploading(false);
  }

  useEffect(() => () => {
    if (crop) URL.revokeObjectURL(crop.url);
  }, [crop]);

  function nextInQueue() {
    if (crop) URL.revokeObjectURL(crop.url);
    const [next, ...rest] = queue;
    if (!next) {
      setCrop(null);
      setQueue([]);
      setUploading(false);
      return;
    }
    setQueue(rest);
    setCrop({ file: next, url: URL.createObjectURL(next) });
    setZoom(1.08);
    setOffset({ x: 0, y: 0 });
    setUploading(false);
  }

  function startDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (!crop) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    setDragStart({ x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y });
  }

  function moveDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (!dragging) return;
    setOffset({
      x: clamp(dragStart.ox + event.clientX - dragStart.x, -180, 180),
      y: clamp(dragStart.oy + event.clientY - dragStart.y, -180, 180)
    });
  }

  function stopDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (dragging) event.currentTarget.releasePointerCapture(event.pointerId);
    setDragging(false);
  }

  function wheelZoom(event: React.WheelEvent<HTMLDivElement>) {
    event.preventDefault();
    const next = zoom + (event.deltaY > 0 ? -0.05 : 0.05);
    setZoom(clamp(next, 1, 3));
  }

  async function cropToBlob() {
    const image = imageRef.current;
    const frame = frameRef.current;
    if (!image || !frame || !crop) return crop.file;
    const width = aspect === 'square' ? 1100 : 900;
    const height = aspect === 'square' ? 1100 : 1200;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return crop.file;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    const baseScale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
    const drawW = image.naturalWidth * baseScale * zoom;
    const drawH = image.naturalHeight * baseScale * zoom;
    const rect = frame.getBoundingClientRect();
    const dx = (width - drawW) / 2 + offset.x * (width / rect.width);
    const dy = (height - drawH) / 2 + offset.y * (height / rect.height);
    ctx.drawImage(image, dx, dy, drawW, drawH);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!blob) return crop.file;
    return new File([blob], crop.file.name.replace(/\.[^.]+$/, '.jpg'), { type: 'image/jpeg' });
  }

  async function saveCrop() {
    if (!crop) return;
    setUploading(true);
    try {
      const croppedFile = await cropToBlob();
      const url = await uploadMedia(croppedFile, storeId);
      onUploaded([url]);
      nextInQueue();
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Upload foto gagal.');
      setUploading(false);
    }
  }

  return (
    <div className="image-input-modern">
      <div className="image-choice-row">
        <button className="icon-btn small-icon" type="button" title="Open Camera" onClick={() => cameraRef.current?.click()}><span>CAM</span><b>Open Camera</b></button>
        <button className="icon-btn small-icon" type="button" title="Upload Gallery" onClick={() => galleryRef.current?.click()}><span>IMG</span><b>Upload Gallery</b></button>
        <span className="image-input-label">{label}</span>
      </div>
      <input ref={cameraRef} hidden type="file" accept="image/*" capture="environment" onChange={(event) => handleFiles(event.target.files)} />
      <input ref={galleryRef} hidden type="file" accept="image/*" multiple={multiple} onChange={(event) => handleFiles(event.target.files)} />
      {uploading ? <span className="mini-upload-loading"><span className="spinner" /> Uploading...</span> : null}

      {crop ? (
        <div className="modal-backdrop crop-modal-backdrop">
          <div className="modal-card crop-modal-card">
            <div className="section-header compact-header">
              <div>
                <p className="eyebrow">Crop Foto</p>
                <h2>{label}</h2>
              </div>
              <button className="icon-btn" type="button" title="Tutup" onClick={closeCrop}>✕</button>
            </div>
            <div
              ref={frameRef}
              className={`crop-frame ${aspect}`}
              onPointerDown={startDrag}
              onPointerMove={moveDrag}
              onPointerUp={stopDrag}
              onPointerCancel={stopDrag}
              onWheel={wheelZoom}
            >
              <img
                ref={imageRef}
                src={crop.url}
                alt="Crop preview"
                draggable={false}
                style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})` }}
              />
              <div className="crop-guide" />
            </div>
            <div className="crop-controls">
              <label>Zoom</label>
              <input type="range" min="1" max="3" step="0.01" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} />
              <small>Geser foto untuk atur posisi. Cubit/scroll atau slider untuk zoom.</small>
            </div>
            <div className="actions crop-actions">
              <button className="btn green" type="button" disabled={uploading} onClick={saveCrop}>{uploading ? <span className="spinner" /> : null}{uploading ? 'Uploading...' : 'Simpan Foto'}</button>
              <button className="btn secondary" type="button" disabled={uploading} onClick={closeCrop}>Batal</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
