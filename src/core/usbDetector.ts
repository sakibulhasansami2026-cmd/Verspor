import type { DacDeviceProfile } from './types';

export interface DetectedUsbDac {
  id: string;
  modelName: string;
  manufacturer: string;
  vendorId?: number;
  productId?: number;
  sinkDeviceId?: string;
  source: 'webusb' | 'audiooutput';
  chipsetHint: string;
  maxSampleRateHz: number;
  maxBitDepth: 24 | 32;
  supportsDsdDop: boolean;
  supportsNativeDsd: boolean;
  hasHardwareVolume: boolean;
}

const KNOWN_USB_AUDIO_VENDORS: Record<number, { brand: string; chipset: string; maxRate: number; nativeDsd: boolean }> = {
  0x2972: { brand: 'FiiO', chipset: 'XMOS UAC2 / ESS Reference DAC', maxRate: 384000, nativeDsd: true },
  0x20b1: { brand: 'XMOS UAC2', chipset: 'XMOS XU208 / XU316 UAC2', maxRate: 384000, nativeDsd: true },
  0x152a: { brand: 'Thesycon UAC2', chipset: 'Thesycon High-Res USB Audio', maxRate: 384000, nativeDsd: true },
  0x2fc6: { brand: 'Moondrop / Tanchjim', chipset: 'Dual Cirrus Logic CS43131', maxRate: 384000, nativeDsd: false },
  0x16d0: { brand: 'Audiophile UAC2', chipset: 'MCS UAC2 Lossless Bridge', maxRate: 384000, nativeDsd: true },
  0x05ac: { brand: 'Apple', chipset: 'CS46L41 Fixed-Gain DAC', maxRate: 48000, nativeDsd: false },
  0x262a: { brand: 'Savitech', chipset: 'Savitech SA9123/SA9227 UAC2', maxRate: 384000, nativeDsd: true },
};

const EXTERNAL_AUDIO_LABEL_HINTS = [
  'usb',
  'dac',
  'fiio',
  'moondrop',
  'ibasso',
  'shanling',
  'topping',
  'smsl',
  'chord',
  'questyle',
  'hidizs',
  'cayin',
  'tempotec',
  'tanchjim',
  'khadas',
  'xmos',
  'uac',
  'dongle',
  'cx31993',
  'alc5686',
  'cs43131',
  'es90',
  'ak44',
  'type-c',
  'usb-c',
  'otg',
];

export function isLikelyExternalUsbAudioLabel(label: string): boolean {
  const lower = label.trim().toLowerCase();
  if (!lower) return false;
  if (
    lower === 'default' ||
    lower === 'communications' ||
    lower.includes('built-in') ||
    lower.includes('internal speaker') ||
    lower.includes('phone earpiece')
  ) {
    return false;
  }
  return EXTERNAL_AUDIO_LABEL_HINTS.some((hint) => lower.includes(hint));
}

export function inferDacCapabilities(
  rawName: string,
  manufacturer?: string,
  vendorId?: number,
  productId?: number
): Omit<DetectedUsbDac, 'id' | 'sinkDeviceId' | 'source'> {
  const cleanName = rawName.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '').trim() || 'USB-C Hi-Fi DAC';
  const lower = cleanName.toLowerCase();
  const vendorPreset = vendorId ? KNOWN_USB_AUDIO_VENDORS[vendorId] : undefined;

  let chipsetHint = vendorPreset?.chipset ?? 'UAC2 Isochronous Audio DAC';
  let maxSampleRateHz = vendorPreset?.maxRate ?? 384000;
  let maxBitDepth: 24 | 32 = 32;
  let supportsNativeDsd = vendorPreset?.nativeDsd ?? true;
  let supportsDsdDop = true;
  let hasHardwareVolume = true;

  if (lower.includes('ka17') || lower.includes('fiio')) {
    chipsetHint = 'ESS ES9069Q · XMOS XU316';
    maxSampleRateHz = 768000;
    supportsNativeDsd = true;
  } else if (lower.includes('dawn') || lower.includes('moondrop') || lower.includes('cs43131')) {
    chipsetHint = 'Dual Cirrus Logic CS43131';
    maxSampleRateHz = 384000;
    supportsNativeDsd = false;
  } else if (lower.includes('ibasso') || lower.includes('dc0')) {
    chipsetHint = 'Dual CS43131 / Sabre UAC2';
    maxSampleRateHz = 384000;
    supportsNativeDsd = true;
  } else if (lower.includes('shanling') || lower.includes('ua')) {
    chipsetHint = 'ESS ES9039Q2M / ES9069Q';
    maxSampleRateHz = 384000;
    supportsNativeDsd = true;
  } else if (lower.includes('apple') || lower.includes('cs46l41') || lower.includes('3.5mm')) {
    chipsetHint = 'Fixed-Gain USB-C DAC';
    maxSampleRateHz = 48000;
    maxBitDepth = 24;
    supportsDsdDop = false;
    supportsNativeDsd = false;
    hasHardwareVolume = false;
  } else if (lower.includes('cx31993') || lower.includes('alc5686')) {
    chipsetHint = lower.includes('cx31993') ? 'Conexant CX31993 32-bit DAC' : 'Realtek ALC5686 32-bit DAC';
    maxSampleRateHz = 384000;
    supportsNativeDsd = false;
    supportsDsdDop = false;
  }

  return {
    modelName: cleanName,
    manufacturer: manufacturer?.trim() || vendorPreset?.brand || 'USB Audio Class 2.0',
    vendorId,
    productId,
    chipsetHint,
    maxSampleRateHz,
    maxBitDepth,
    supportsDsdDop,
    supportsNativeDsd,
    hasHardwareVolume,
  };
}

interface WebUsbDeviceLike {
  productName?: string;
  manufacturerName?: string;
  vendorId?: number;
  productId?: number;
  deviceClass?: number;
  configuration?: {
    interfaces?: {
      alternates?: { interfaceClass?: number }[];
    }[];
  };
}

function isUsbAudioDevice(dev: WebUsbDeviceLike): boolean {
  if (dev.vendorId && KNOWN_USB_AUDIO_VENDORS[dev.vendorId]) return true;
  if (dev.deviceClass === 1) return true;
  const alts = dev.configuration?.interfaces?.flatMap((i) => i.alternates ?? []) ?? [];
  if (alts.some((a) => a.interfaceClass === 1)) return true;
  return isLikelyExternalUsbAudioLabel(dev.productName || '');
}

export async function scanConnectedUsbDacs(): Promise<DetectedUsbDac[]> {
  if (typeof navigator === 'undefined') return [];
  const found: DetectedUsbDac[] = [];
  const seenNames = new Set<string>();

  // 1. Check MediaDevices audiooutput (automatic plug-in detection without extra WebUSB dialog)
  if (navigator.mediaDevices?.enumerateDevices) {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      for (const dev of devices) {
        if (dev.kind !== 'audiooutput') continue;
        if (!isLikelyExternalUsbAudioLabel(dev.label)) continue;
        const caps = inferDacCapabilities(dev.label);
        const key = caps.modelName.toLowerCase();
        seenNames.add(key);
        found.push({
          ...caps,
          id: `usb-sink-${dev.deviceId.slice(0, 12) || key.replace(/[^a-z0-9]+/g, '-')}`,
          sinkDeviceId: dev.deviceId,
          source: 'audiooutput',
        });
      }
    } catch {
      // Ignore permission-restricted enumerateDevices errors
    }
  }

  // 2. Check paired WebUSB devices for rich productName + VID:PID
  const navUsb = (navigator as Navigator & {
    usb?: { getDevices?: () => Promise<WebUsbDeviceLike[]> };
  }).usb;
  if (navUsb?.getDevices) {
    try {
      const usbDevices = await navUsb.getDevices();
      for (const udev of usbDevices) {
        if (!isUsbAudioDevice(udev)) continue;
        const name = udev.productName || `${udev.manufacturerName || 'USB'} Audio DAC`;
        const caps = inferDacCapabilities(name, udev.manufacturerName, udev.vendorId, udev.productId);
        const key = caps.modelName.toLowerCase();
        const existingIdx = found.findIndex((f) => f.modelName.toLowerCase().includes(key) || key.includes(f.modelName.toLowerCase()));
        if (existingIdx >= 0) {
          found[existingIdx] = {
            ...found[existingIdx],
            vendorId: udev.vendorId,
            productId: udev.productId,
            manufacturer: caps.manufacturer,
            modelName: caps.modelName,
          };
        } else if (!seenNames.has(key)) {
          seenNames.add(key);
          const hexId =
            udev.vendorId !== undefined && udev.productId !== undefined
              ? `${udev.vendorId.toString(16).padStart(4, '0')}-${udev.productId.toString(16).padStart(4, '0')}`
              : key.replace(/[^a-z0-9]+/g, '-');
          found.push({
            ...caps,
            id: `webusb-${hexId}`,
            source: 'webusb',
          });
        }
      }
    } catch {
      // Ignore WebUSB access restrictions
    }
  }

  return found;
}

export async function requestUsbDacPermission(): Promise<DetectedUsbDac | null> {
  if (typeof navigator === 'undefined') return null;
  const navUsb = (navigator as Navigator & {
    usb?: { requestDevice: (opts: { filters: unknown[] }) => Promise<WebUsbDeviceLike> };
  }).usb;
  if (!navUsb?.requestDevice) return null;

  try {
    const dev = await navUsb.requestDevice({
      filters: [
        { classCode: 1 }, // USB Audio Class (UAC1 / UAC2)
        { vendorId: 0x2972 }, // FiiO
        { vendorId: 0x20b1 }, // XMOS
        { vendorId: 0x2fc6 }, // Moondrop / Tanchjim
        { vendorId: 0x152a }, // Thesycon
      ],
    });
    const name = dev.productName || `${dev.manufacturerName || 'USB-C'} UAC2 DAC`;
    const caps = inferDacCapabilities(name, dev.manufacturerName, dev.vendorId, dev.productId);
    const hexId =
      dev.vendorId !== undefined && dev.productId !== undefined
        ? `${dev.vendorId.toString(16).padStart(4, '0')}-${dev.productId.toString(16).padStart(4, '0')}`
        : caps.modelName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    return {
      ...caps,
      id: `webusb-${hexId}`,
      source: 'webusb',
    };
  } catch {
    return null;
  }
}

export function subscribeUsbDacChanges(onChange: () => void): () => void {
  if (typeof navigator === 'undefined') return () => {};
  const cleanups: (() => void)[] = [];

  if (navigator.mediaDevices?.addEventListener) {
    const handler = () => onChange();
    navigator.mediaDevices.addEventListener('devicechange', handler);
    cleanups.push(() => navigator.mediaDevices.removeEventListener('devicechange', handler));
  }

  const navUsb = (navigator as Navigator & {
    usb?: {
      addEventListener?: (type: string, listener: () => void) => void;
      removeEventListener?: (type: string, listener: () => void) => void;
    };
  }).usb;
  if (navUsb?.addEventListener && navUsb.removeEventListener) {
    const onConnect = () => onChange();
    const onDisconnect = () => onChange();
    navUsb.addEventListener('connect', onConnect);
    navUsb.addEventListener('disconnect', onDisconnect);
    cleanups.push(() => {
      navUsb.removeEventListener?.('connect', onConnect);
      navUsb.removeEventListener?.('disconnect', onDisconnect);
    });
  }

  return () => {
    for (const fn of cleanups) fn();
  };
}

export function buildProfileFromDetectedDac(detected: DetectedUsbDac, existing?: DacDeviceProfile): DacDeviceProfile {
  return {
    id: existing?.id || detected.id,
    name: detected.modelName,
    chipset: `${detected.manufacturer} · ${detected.chipsetHint}`,
    connectionType: 'USB-C OTG',
    driverPath: 'Path B (Custom NDK libusb UAC2)',
    maxSampleRateHz: existing?.maxSampleRateHz ?? detected.maxSampleRateHz,
    maxBitDepth: existing?.maxBitDepth ?? detected.maxBitDepth,
    supportsDsdDop: detected.supportsDsdDop,
    supportsNativeDsd: detected.supportsNativeDsd,
    hasHardwareVolume: detected.hasHardwareVolume,
    minDb: existing?.minDb ?? -60,
    maxDb: existing?.maxDb ?? 0,
    resDb: existing?.resDb ?? 0.5,
    currentDb: existing?.currentDb ?? -18,
    volumeStep: existing?.volumeStep ?? 72,
    maxVolumeBoostDb: existing?.maxVolumeBoostDb ?? 0,
    gainMode: existing?.gainMode ?? 'high',
    usbExclusiveMode: true,
    bitPerfectEnabled: true,
    sampleRateAutoSwitch: true,
    dsdMode: detected.supportsNativeDsd ? 'native' : detected.supportsDsdDop ? 'dop' : 'pcm',
    digitalFilter: existing?.digitalFilter ?? 'minimum-phase',
    usbBufferMs: existing?.usbBufferMs ?? 20,
    usbVendorId: detected.vendorId,
    usbProductId: detected.productId,
    sinkDeviceId: detected.sinkDeviceId,
    isDetectedLive: true,
  };
}
