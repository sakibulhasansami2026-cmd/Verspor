import { getNativeAndroidUsbDacs, hasNativePlaybackEngine } from './androidBridge';
import type { DacDeviceProfile } from './types';

export interface DetectedUsbDac {
  id: string;
  modelName: string;
  manufacturer: string;
  vendorId?: number;
  productId?: number;
  sinkDeviceId?: string;
  source: 'webusb' | 'audiooutput' | 'android-native';
  connectionType?: 'USB-C OTG' | 'Bluetooth LDAC' | 'Internal AudioTrack';
  chipsetHint: string;
  maxSampleRateHz: number;
  maxBitDepth: 24 | 32;
  supportsDsdDop: boolean;
  supportsNativeDsd: boolean;
  hasHardwareVolume: boolean;
}

export interface UsbScanReport {
  devices: DetectedUsbDac[];
  hasRedactedAudioOutputs: boolean;
  webUsbSupported: boolean;
}

const KNOWN_USB_AUDIO_VENDORS: Record<
  number,
  { brand: string; chipset: string; maxRate: number; nativeDsd: boolean }
> = {
  0x2972: { brand: 'FiiO', chipset: 'XMOS UAC2 / ESS Reference DAC', maxRate: 384000, nativeDsd: true },
  0x20b1: { brand: 'XMOS UAC2', chipset: 'XMOS XU208 / XU316 UAC2', maxRate: 384000, nativeDsd: true },
  0x152a: { brand: 'Thesycon UAC2', chipset: 'Thesycon High-Res USB Audio', maxRate: 384000, nativeDsd: true },
  0x2fc6: { brand: 'Moondrop / Tanchjim', chipset: 'Dual Cirrus Logic CS43131', maxRate: 384000, nativeDsd: false },
  0x16d0: { brand: 'Audiophile UAC2', chipset: 'MCS UAC2 Lossless Bridge', maxRate: 384000, nativeDsd: true },
  0x05ac: { brand: 'Apple', chipset: 'CS46L41 Fixed-Gain DAC', maxRate: 48000, nativeDsd: false },
  0x262a: { brand: 'Savitech', chipset: 'Savitech SA9123/SA9227 UAC2', maxRate: 384000, nativeDsd: true },
  0x0bda: { brand: 'Realtek USB Hi-Fi', chipset: 'Realtek ALC5686 / ALC4080 UAC2', maxRate: 384000, nativeDsd: false },
  0x0572: { brand: 'Conexant', chipset: 'Conexant CX31993 32-bit DAC', maxRate: 384000, nativeDsd: false },
  0x0c76: { brand: 'Synaptics / Conexant', chipset: 'CX31993 Hi-Res Type-C DAC', maxRate: 384000, nativeDsd: false },
  0x329f: { brand: 'ESS Technology', chipset: 'ESS Sabre ES9280AC Pro UAC2', maxRate: 384000, nativeDsd: true },
  0x0d8c: { brand: 'C-Media', chipset: 'CM6631A / CM6533 UAC2', maxRate: 192000, nativeDsd: false },
  0x1852: { brand: 'TempoTec / Chord', chipset: 'UAC2 Hi-Res Bridge', maxRate: 384000, nativeDsd: true },
  0x3336: { brand: 'iBasso Audio', chipset: 'CS43131 / Sabre UAC2', maxRate: 384000, nativeDsd: true },
  0x1902: { brand: 'Shanling / SMSL', chipset: 'ESS Sabre / AKM UAC2', maxRate: 384000, nativeDsd: true },
  0x2207: { brand: 'HiBy / Cayin', chipset: 'UAC2 Direct PCM/DSD', maxRate: 384000, nativeDsd: true },
};

const EXTERNAL_AUDIO_LABEL_HINTS = [
  'usb',
  'dac',
  'fiio',
  'moondrop',
  'ibasso',
  'shanling',
  'hiby',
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
  'alc4080',
  'cs43131',
  'cs46l41',
  'es90',
  'es92',
  'ak44',
  'type-c',
  'usb-c',
  'otg',
  'realtek usb',
  'conexant',
  'wired headset',
  'wired headphones',
  'external audio',
  'digital audio',
  'hi-res',
];

export function isLikelyBluetoothAudioLabel(label: string): boolean {
  const lower = label.trim().toLowerCase();
  if (!lower) return false;
  return (
    lower.includes('bluetooth') ||
    lower.includes('a2dp') ||
    lower.includes('ldac') ||
    lower.includes('aptx') ||
    lower.includes('airpods') ||
    lower.includes('galaxy buds') ||
    lower.includes('tws') ||
    lower.includes('ble ') ||
    lower.includes('wireless')
  );
}

export function isLikelyExternalUsbAudioLabel(label: string): boolean {
  const lower = label.trim().toLowerCase();
  if (!lower) return false;
  if (
    lower === 'default' ||
    lower === 'communications' ||
    lower.includes('built-in') ||
    lower.includes('internal speaker') ||
    lower.includes('phone earpiece') ||
    isLikelyBluetoothAudioLabel(lower)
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
  const cleanName =
    rawName.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '').trim() || 'USB-C Hi-Fi DAC';
  const lower = cleanName.toLowerCase();
  const vendorPreset = vendorId ? KNOWN_USB_AUDIO_VENDORS[vendorId] : undefined;

  let chipsetHint = vendorPreset?.chipset ?? 'UAC2 Isochronous Audio DAC';
  let maxSampleRateHz = vendorPreset?.maxRate ?? 384000;
  let maxBitDepth: 24 | 32 = 32;
  const supportsNativeDsd = false;
  const supportsDsdDop = false;
  let hasHardwareVolume = true;

  if (lower.includes('ka17') || lower.includes('fiio')) {
    chipsetHint = 'ESS ES9069Q · XMOS XU316';
    maxSampleRateHz = 768000;
  } else if (lower.includes('dawn') || lower.includes('moondrop') || lower.includes('cs43131')) {
    chipsetHint = 'Dual Cirrus Logic CS43131';
    maxSampleRateHz = 384000;
  } else if (lower.includes('ibasso') || lower.includes('dc0')) {
    chipsetHint = 'Dual CS43131 / Sabre UAC2';
    maxSampleRateHz = 384000;
  } else if (lower.includes('shanling') || lower.includes('ua')) {
    chipsetHint = 'ESS ES9039Q2M / ES9069Q';
    maxSampleRateHz = 384000;
  } else if (lower.includes('apple') || lower.includes('cs46l41') || lower.includes('3.5mm')) {
    chipsetHint = 'Fixed-Gain USB-C DAC';
    maxSampleRateHz = 48000;
    maxBitDepth = 24;
    hasHardwareVolume = false;
  } else if (lower.includes('cx31993') || lower.includes('alc5686')) {
    chipsetHint = lower.includes('cx31993')
      ? 'Conexant CX31993 32-bit DAC'
      : 'Realtek ALC5686 32-bit DAC';
    maxSampleRateHz = 384000;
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

export async function scanUsbDacsDetailed(): Promise<UsbScanReport> {
  if (typeof navigator === 'undefined') {
    return { devices: [], hasRedactedAudioOutputs: false, webUsbSupported: false };
  }

  const found: DetectedUsbDac[] = [];
  const seenNames = new Set<string>();
  let hasRedactedAudioOutputs = false;

  // 0. Native Android APK AudioManager / UsbManager query (strictly physical USB-C OTG devices)
  const nativeAndroid = hasNativePlaybackEngine();
  const nativeDacs = await getNativeAndroidUsbDacs();
  for (const nd of nativeDacs) {
    if (nd.connectionType === 'Bluetooth LDAC' || isLikelyBluetoothAudioLabel(nd.modelName)) {
      continue;
    }
    const caps = inferDacCapabilities(nd.modelName, nd.manufacturer, nd.vendorId, nd.productId);
    const key = caps.modelName.toLowerCase();
    seenNames.add(key);
    found.push({
      ...caps,
      id: nd.id || `android-usb-${key.replace(/[^a-z0-9]+/g, '-')}`,
      maxSampleRateHz: nd.maxSampleRateHz ?? caps.maxSampleRateHz,
      supportsNativeDsd: false,
      supportsDsdDop: false,
      hasHardwareVolume: nd.hasHardwareVolume ?? caps.hasHardwareVolume,
      connectionType: 'USB-C OTG',
      source: 'android-native',
    });
  }

  if (nativeAndroid) {
    return { devices: found, hasRedactedAudioOutputs: false, webUsbSupported: false };
  }

  // 1. Browser MediaDevices audiooutput (Desktop / Web Preview only)
  if (navigator.mediaDevices?.enumerateDevices) {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      for (const dev of devices) {
        if (dev.kind !== 'audiooutput') continue;
        if (!dev.label.trim()) {
          hasRedactedAudioOutputs = true;
          continue;
        }
        if (!isLikelyExternalUsbAudioLabel(dev.label)) continue;
        const caps = inferDacCapabilities(dev.label);
        const key = caps.modelName.toLowerCase();
        if (seenNames.has(key)) continue;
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

  // 2. Previously authorized WebUSB devices
  const navUsb = (navigator as Navigator & {
    usb?: { getDevices?: () => Promise<WebUsbDeviceLike[]> };
  }).usb;
  const webUsbSupported = Boolean(navUsb);
  if (navUsb?.getDevices) {
    try {
      const usbDevices = await navUsb.getDevices();
      for (const udev of usbDevices) {
        if (!isUsbAudioDevice(udev)) continue;
        const name = udev.productName || `${udev.manufacturerName || 'USB'} Audio DAC`;
        const caps = inferDacCapabilities(name, udev.manufacturerName, udev.vendorId, udev.productId);
        const key = caps.modelName.toLowerCase();
        const existingIdx = found.findIndex(
          (f) => f.modelName.toLowerCase().includes(key) || key.includes(f.modelName.toLowerCase())
        );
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

  return { devices: found, hasRedactedAudioOutputs, webUsbSupported };
}

export async function scanConnectedUsbDacs(): Promise<DetectedUsbDac[]> {
  const report = await scanUsbDacsDetailed();
  return report.devices;
}

/**
 * Unlocks redacted OS audiooutput hardware labels on Android/Desktop Chrome so USB-C dongles
 * attached via kernel snd-usb-audio driver become visible to enumerateDevices().
 */
export async function unlockAudioOutputLabels(): Promise<UsbScanReport> {
  if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
    } catch {
      // User denied or no mic input; still attempt re-enumeration
    }
  }
  return scanUsbDacsDetailed();
}

export interface UsbPermissionAttemptResult {
  device: DetectedUsbDac | null;
  reason: 'connected' | 'webusb-unavailable' | 'cancelled-or-kernel-bound' | 'audiooutput-detected';
}

export async function requestUsbDacPermissionDetailed(): Promise<UsbPermissionAttemptResult> {
  if (typeof navigator === 'undefined') {
    return { device: null, reason: 'webusb-unavailable' };
  }

  // First check native Android or audiooutput devices
  const preScan = await scanConnectedUsbDacs();
  if (preScan.length > 0 && !(navigator as Navigator & { usb?: unknown }).usb) {
    return { device: preScan[0], reason: 'audiooutput-detected' };
  }

  const navUsb = (navigator as Navigator & {
    usb?: { requestDevice: (opts: { filters: unknown[] }) => Promise<WebUsbDeviceLike> };
  }).usb;
  if (!navUsb?.requestDevice) {
    if (preScan.length > 0) return { device: preScan[0], reason: 'audiooutput-detected' };
    return { device: null, reason: 'webusb-unavailable' };
  }

  try {
    const dev = await navUsb.requestDevice({
      filters: [
        { classCode: 1 }, // USB Audio Class (UAC1 / UAC2)
        { vendorId: 0x2972 }, // FiiO
        { vendorId: 0x20b1 }, // XMOS
        { vendorId: 0x2fc6 }, // Moondrop / Tanchjim
        { vendorId: 0x152a }, // Thesycon
        { vendorId: 0x262a }, // Savitech
        { vendorId: 0x0bda }, // Realtek USB Audio
        { vendorId: 0x0572 }, // Conexant CX31993
        { vendorId: 0x0c76 }, // Synaptics CX31993
        { vendorId: 0x329f }, // ESS Sabre
        { vendorId: 0x3336 }, // iBasso
        { vendorId: 0x1902 }, // Shanling / SMSL
        { vendorId: 0x1852 }, // TempoTec / Chord
        { vendorId: 0x2207 }, // HiBy / Cayin
        { vendorId: 0x05ac }, // Apple USB-C
      ],
    });
    const name = dev.productName || `${dev.manufacturerName || 'USB-C'} UAC2 DAC`;
    const caps = inferDacCapabilities(name, dev.manufacturerName, dev.vendorId, dev.productId);
    const hexId =
      dev.vendorId !== undefined && dev.productId !== undefined
        ? `${dev.vendorId.toString(16).padStart(4, '0')}-${dev.productId.toString(16).padStart(4, '0')}`
        : caps.modelName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    return {
      device: {
        ...caps,
        id: `webusb-${hexId}`,
        source: 'webusb',
      },
      reason: 'connected',
    };
  } catch {
    const postScan = await scanConnectedUsbDacs();
    if (postScan.length > 0) return { device: postScan[0], reason: 'audiooutput-detected' };
    return { device: null, reason: 'cancelled-or-kernel-bound' };
  }
}

export async function requestUsbDacPermission(): Promise<DetectedUsbDac | null> {
  const res = await requestUsbDacPermissionDetailed();
  return res.device;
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

  const win = window as unknown as {
    __vesperOnUsbDacChanged?: () => void;
  };
  const prevNativeCb = win.__vesperOnUsbDacChanged;
  win.__vesperOnUsbDacChanged = () => {
    prevNativeCb?.();
    onChange();
  };
  cleanups.push(() => {
    win.__vesperOnUsbDacChanged = prevNativeCb;
  });

  return () => {
    for (const fn of cleanups) fn();
  };
}

export function buildProfileFromDetectedDac(
  detected: DetectedUsbDac,
  existing?: DacDeviceProfile
): DacDeviceProfile {
  const connType = detected.connectionType ?? 'USB-C OTG';
  const isBt = connType === 'Bluetooth LDAC';
  return {
    id: existing?.id || detected.id,
    name: detected.modelName,
    chipset: isBt ? detected.chipsetHint : `${detected.manufacturer} · ${detected.chipsetHint}`,
    connectionType: connType,
    driverPath: isBt
      ? 'Android AudioTrack'
      : detected.source === 'android-native'
      ? 'Path B (Custom NDK libusb UAC2)'
      : 'Path A (Android 14+ Bit-Perfect Mixer)',
    maxSampleRateHz: existing?.maxSampleRateHz ?? detected.maxSampleRateHz,
    maxBitDepth: existing?.maxBitDepth ?? detected.maxBitDepth,
    supportsDsdDop: false,
    supportsNativeDsd: false,
    hasHardwareVolume: detected.hasHardwareVolume,
    minDb: existing?.minDb ?? -60,
    maxDb: existing?.maxDb ?? 0,
    resDb: existing?.resDb ?? 0.5,
    currentDb: existing?.currentDb ?? -18,
    volumeStep: existing?.volumeStep ?? 72,
    maxVolumeBoostDb: 0,
    gainMode: 'low',
    usbExclusiveMode: !isBt,
    bitPerfectEnabled: !isBt,
    sampleRateAutoSwitch: !isBt,
    dsdMode: 'pcm',
    digitalFilter: existing?.digitalFilter ?? 'minimum-phase',
    usbBufferMs: existing?.usbBufferMs ?? 20,
    usbVendorId: detected.vendorId,
    usbProductId: detected.productId,
    sinkDeviceId: detected.sinkDeviceId,
    isDetectedLive: !isBt,
  };
}

export function isSameDetectedUsbDevice(
  prevConnectedId: string | null,
  activeDac:
    | { id?: string; name?: string; usbVendorId?: number; usbProductId?: number }
    | null
    | undefined,
  candidate: Pick<DetectedUsbDac, 'id' | 'modelName' | 'vendorId' | 'productId'>
): boolean {
  if (!prevConnectedId) return false;
  if (prevConnectedId === candidate.id) return true;
  if (
    activeDac?.usbVendorId &&
    activeDac?.usbProductId &&
    candidate.vendorId &&
    candidate.productId &&
    activeDac.usbVendorId === candidate.vendorId &&
    activeDac.usbProductId === candidate.productId
  ) {
    return true;
  }
  const activeName = (activeDac?.name ?? '').trim().toLowerCase();
  const candName = candidate.modelName.trim().toLowerCase();
  return Boolean(activeName && candName && activeName === candName);
}
