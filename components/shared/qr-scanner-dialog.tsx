"use client";

import jsQR from "jsqr";
import { Camera, QrCode, Upload } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";

import { useToast } from "@/components/toast/toast-context";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export function QrScannerDialog({ open, onOpenChange, onDetected }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDetected: (value: string) => void;
}) {
  const { error: showError } = useToast();
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const qrFileInputRef = useRef<HTMLInputElement>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStatus, setCameraStatus] = useState("Chọn quét bằng camera hoặc tải ảnh chứa mã QR từ máy.");

  const stopCamera = useCallback(() => {
    const video = videoRef.current;
    if (video?.srcObject) {
      (video.srcObject as MediaStream).getTracks().forEach((track) => track.stop());
      video.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    if (!open) queueMicrotask(() => stopCamera());
    return () => stopCamera();
  }, [open, stopCamera]);

  useEffect(() => {
    if (!open || !cameraActive) return;
    let rafId = 0;
    let cancelled = false;
    const scanFrame = () => {
      if (cancelled) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (context) {
          context.drawImage(video, 0, 0, canvas.width, canvas.height);
          const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(imageData.data, imageData.width, imageData.height);
          if (code?.data?.trim()) { stopCamera(); onDetected(code.data); return; }
        }
      }
      rafId = window.requestAnimationFrame(scanFrame);
    };
    rafId = window.requestAnimationFrame(scanFrame);
    return () => { cancelled = true; window.cancelAnimationFrame(rafId); };
  }, [cameraActive, onDetected, open, stopCamera]);

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      showError("Trình duyệt không hỗ trợ camera", "Vui lòng chọn ảnh QR từ máy.");
      return;
    }
    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
      setCameraActive(true);
      setCameraStatus("Đưa mã QR vào khung hình để hệ thống tự động nhận diện.");
    } catch {
      showError("Không thể mở camera", "Vui lòng cấp quyền camera hoặc dùng tùy chọn tải ảnh mã QR.");
    }
  }

  function handleQrImageUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const canvas = canvasRef.current ?? document.createElement("canvas");
      canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      URL.revokeObjectURL(objectUrl);
      if (!context) { showError("Không thể đọc ảnh QR", "Vui lòng thử lại với ảnh khác."); return; }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(imageData.data, imageData.width, imageData.height);
      if (code?.data?.trim()) { stopCamera(); onDetected(code.data); }
      else showError("Không tìm thấy mã QR trong ảnh", "Vui lòng chọn ảnh rõ nét hơn hoặc quét bằng camera.");
    };
    image.onerror = () => { URL.revokeObjectURL(objectUrl); showError("Không thể mở ảnh", "Vui lòng chọn tệp ảnh hợp lệ."); };
    image.src = objectUrl;
    event.target.value = "";
  }

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent>
      <DialogHeader><DialogTitle>Quét mã QR lấy mã bảo hiểm y tế</DialogTitle><DialogDescription>{cameraStatus}</DialogDescription></DialogHeader>
      <div className="mt-4 space-y-4">
        <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-xl border bg-muted/40">
          <video ref={videoRef} playsInline muted className={cn("size-full object-cover", !cameraActive && "hidden")} />
          {!cameraActive ? <div className="flex flex-col items-center gap-2 px-4 text-center text-muted-foreground"><QrCode className="size-10" /><p className="text-xs">Camera đang tắt. Bấm “Bật camera” hoặc chọn ảnh QR.</p></div> : null}
        </div>
        <canvas ref={canvasRef} className="hidden" />
        <input ref={qrFileInputRef} type="file" accept="image/*" className="hidden" onChange={handleQrImageUpload} />
        <div className="flex flex-wrap gap-2">
          {cameraActive ? <Button type="button" variant="outline" onClick={stopCamera}>Tắt camera</Button> : <Button type="button" onClick={startCamera}><Camera />Bật camera</Button>}
          <Button type="button" variant="outline" onClick={() => qrFileInputRef.current?.click()}><Upload />Chọn ảnh QR từ máy</Button>
        </div>
      </div>
      <DialogFooter><DialogClose render={<Button type="button" variant="outline" />}>Đóng</DialogClose></DialogFooter>
    </DialogContent>
  </Dialog>;
}
