declare module 'qrcode' {
  export interface QRCodeOptions {
    width?: number;
    margin?: number;
    color?: { dark?: string; light?: string };
  }
  export function toCanvas(text: string, options?: QRCodeOptions): Promise<HTMLCanvasElement>;
  export function toDataURL(text: string, options?: QRCodeOptions): Promise<string>;
  export function toString(text: string, options?: QRCodeOptions): Promise<string>;
}
