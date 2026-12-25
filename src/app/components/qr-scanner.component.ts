import { Component, EventEmitter, Input, Output, ViewChild, ElementRef, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
type JsQr = typeof import('jsqr').default;

@Component({
  selector: 'app-qr-scanner',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div class="bg-white rounded-lg p-6 max-w-md w-full mx-4">
        <!-- Header -->
        <h2 class="text-2xl font-bold text-gray-900 mb-2">Scan QR Code</h2>
        <p class="text-gray-600 text-sm mb-6">Position the gate QR code in the camera view</p>

        <!-- Camera Container -->
        <div class="relative bg-black rounded-lg overflow-hidden mb-4" style="aspect-ratio: 1 / 1;">
          <video
            #videoElement
            autoplay
            playsinline
            class="w-full h-full object-cover"
          ></video>

          <!-- Scanning Indicator -->
          <div class="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div class="w-48 h-48 border-2 border-green-400 rounded-lg animate-pulse" style="box-shadow: 0 0 10px rgba(74, 222, 128, 0.5);"></div>
          </div>

          <!-- Error Overlay -->
          <div *ngIf="error" class="absolute inset-0 bg-red-500/80 flex items-center justify-center">
            <div class="text-white text-center">
              <p class="font-semibold">{{ error }}</p>
            </div>
          </div>
        </div>

        <!-- Hidden Canvas for QR Decoding -->
        <canvas #canvasElement style="display: none;"></canvas>

        <!-- Status Message -->
        <div *ngIf="status" class="mb-4 p-3 bg-blue-50 border border-blue-200 rounded-lg">
          <p class="text-sm text-blue-700">{{ status }}</p>
        </div>

        <!-- Buttons -->
        <div class="flex gap-3">
          <button
            (click)="toggleCamera()"
            class="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition font-medium"
          >
            {{ cameraActive ? 'Stop Camera' : 'Start Camera' }}
          </button>
          <button
            (click)="closeScanner()"
            class="flex-1 px-4 py-2 text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition font-medium"
          >
            Close
          </button>
        </div>

        <!-- Instructions -->
        <p class="text-xs text-gray-500 text-center mt-4">
          Make sure the QR code is fully visible in the frame
        </p>
      </div>
    </div>
  `,
  styles: [`
    :host {
      display: block;
    }
  `]
})
export class QrScannerComponent implements OnInit, OnDestroy {
  @Input() expectedGateId: string = '';
  @Output() onScan = new EventEmitter<{ gateId: string; url: string }>();
  @Output() onClose = new EventEmitter<void>();

  @ViewChild('videoElement') videoElement!: ElementRef<HTMLVideoElement>;
  @ViewChild('canvasElement') canvasElement!: ElementRef<HTMLCanvasElement>;

  cameraActive = false;
  error: string | null = null;
  status = 'Initializing camera...';

  private animationFrameId: number | null = null;
  private stream: MediaStream | null = null;
  private decode: JsQr | null = null;

  async ngOnInit() {
    await this.startCamera();
  }

  ngOnDestroy() {
    this.stopCamera();
  }

  async startCamera() {
    try {
      this.error = null;
      this.status = 'Requesting camera access...';

      const constraints = {
        video: {
          facingMode: 'environment',
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: false
      };

      this.stream = await navigator.mediaDevices.getUserMedia(constraints);
      const video = this.videoElement.nativeElement;
      video.srcObject = this.stream;

      // Wait for video to load
      await new Promise(resolve => {
        video.onloadedmetadata = () => resolve(null);
      });

      this.cameraActive = true;
      this.status = 'Camera ready - scanning for QR code...';
      this.scanQrCode();
    } catch (err) {
      const e = err as DOMException;
      this.cameraActive = false;
      this.error = `Camera error: ${e.message}`;
      this.status = '';

      if (e.name === 'NotAllowedError') {
        this.error = 'Camera permission denied. Please allow access to continue.';
      } else if (e.name === 'NotFoundError') {
        this.error = 'No camera found. Please check your device.';
      } else if (e.name === 'NotSupportedError') {
        this.error = 'Camera not supported in this browser.';
      }
    }
  }

  stopCamera() {
    if (this.stream) {
      this.stream.getTracks().forEach(track => track.stop());
      this.stream = null;
    }

    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }

    this.cameraActive = false;
  }

  private scanQrCode() {
    if (!this.cameraActive) return;
    if (!this.decode) {
      import('jsqr').then(m => {
        this.decode = m.default;
        this.scanQrCode();
      });
      return;
    }

    const video = this.videoElement.nativeElement;
    const canvas = this.canvasElement.nativeElement;
    const context = canvas.getContext('2d');

    if (!context || video.videoWidth === 0) {
      this.animationFrameId = requestAnimationFrame(() => this.scanQrCode());
      return;
    }

    // Set canvas dimensions to match video
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    // Draw video frame to canvas
    context.drawImage(video, 0, 0, canvas.width, canvas.height);

    // Get image data
    const imageData = context.getImageData(0, 0, canvas.width, canvas.height);

    // Scan for QR code
    const code = this.decode(imageData.data, imageData.width, imageData.height);

    if (code) {
      // Extract gate ID from QR code URL
      const url = code.data;
      const match = url.match(/\/gate\/([a-f0-9-]+)/i);

      if (match) {
        const gateId = match[1];

        // Verify it matches expected gate if provided
        if (this.expectedGateId && gateId.toLowerCase() !== this.expectedGateId.toLowerCase()) {
          this.error = `Wrong gate! Expected: ${this.expectedGateId}`;
          this.status = '';
          this.animationFrameId = requestAnimationFrame(() => this.scanQrCode());
          return;
        }

        // Success - emit scanned data
        this.onScan.emit({ gateId, url });
        return;
      } else {
        this.error = 'Invalid QR code format';
        this.status = '';
      }
    }

    // Continue scanning
    this.animationFrameId = requestAnimationFrame(() => this.scanQrCode());
  }

  toggleCamera() {
    if (this.cameraActive) {
      this.stopCamera();
    } else {
      this.startCamera();
    }
  }

  closeScanner() {
    this.stopCamera();
    this.onClose.emit();
  }
}
