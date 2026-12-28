#include "vesper_usb_audio.h"

#include <algorithm>
#include <cerrno>
#include <chrono>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <fcntl.h>
#include <linux/usb/ch9.h>
#include <linux/usbdevice_fs.h>
#include <poll.h>
#include <sys/ioctl.h>
#include <sys/resource.h>
#include <unistd.h>

#ifdef __ANDROID__
#include <android/log.h>
#include <jni.h>
#define VLOGI(...) __android_log_print(ANDROID_LOG_INFO, "VesperUsbAudio", __VA_ARGS__)
#define VLOGW(...) __android_log_print(ANDROID_LOG_WARN, "VesperUsbAudio", __VA_ARGS__)
#define VLOGE(...) __android_log_print(ANDROID_LOG_ERROR, "VesperUsbAudio", __VA_ARGS__)
#else
#define VLOGI(...) ((void)0)
#define VLOGW(...) ((void)0)
#define VLOGE(...) ((void)0)
#endif

namespace vesper::usb {

namespace {

#ifdef __ANDROID__
std::atomic<JavaVM*> g_javaVm{nullptr};

void boostNativeThreadUrgentAudio() {
  setpriority(PRIO_PROCESS, 0, -19);
  JavaVM* vm = g_javaVm.load();
  if (!vm) return;
  JNIEnv* env = nullptr;
  bool attached = false;
  if (vm->GetEnv(reinterpret_cast<void**>(&env), JNI_VERSION_1_6) != JNI_OK) {
    JavaVMAttachArgs args{JNI_VERSION_1_6, "VesperUsbUrbWorker", nullptr};
    if (vm->AttachCurrentThread(&env, &args) == JNI_OK && env != nullptr) {
      attached = true;
    }
  }
  if (env) {
    jclass processCls = env->FindClass("android/os/Process");
    if (processCls) {
      jmethodID setPrioMid = env->GetStaticMethodID(processCls, "setThreadPriority", "(I)V");
      if (setPrioMid) {
        // android.os.Process.THREAD_PRIORITY_URGENT_AUDIO == -19
        env->CallStaticVoidMethod(processCls, setPrioMid, -19);
      }
      env->DeleteLocalRef(processCls);
    }
    if (env->ExceptionCheck()) {
      env->ExceptionClear();
    }
  }
  if (attached) {
    vm->DetachCurrentThread();
  }
}
#endif

constexpr uint8_t USB_CLASS_AUDIO_CODE = 0x01;
constexpr uint8_t USB_SUBCLASS_AUDIOCONTROL = 0x01;
constexpr uint8_t USB_SUBCLASS_AUDIOSTREAMING = 0x02;
constexpr uint8_t USB_DT_INTERFACE_CODE = 0x04;
constexpr uint8_t USB_DT_ENDPOINT_CODE = 0x05;
constexpr uint8_t kDescCsInterface = 0x24;

constexpr uint8_t UAC_PROTO_V2 = 0x20;

// AudioControl subtypes
constexpr uint8_t UAC_AC_INPUT_TERMINAL = 0x02;
constexpr uint8_t UAC_AC_OUTPUT_TERMINAL = 0x03;
constexpr uint8_t UAC2_AC_CLOCK_SOURCE = 0x0A;
constexpr uint8_t UAC2_AC_CLOCK_SELECTOR = 0x0B;

// AudioStreaming subtypes
constexpr uint8_t UAC_AS_GENERAL = 0x01;
constexpr uint8_t UAC_FORMAT_TYPE = 0x02;

inline uint16_t readLe16(const uint8_t* p) {
  return static_cast<uint16_t>(p[0]) | (static_cast<uint16_t>(p[1]) << 8);
}

inline uint32_t readLe24(const uint8_t* p) {
  return static_cast<uint32_t>(p[0]) |
         (static_cast<uint32_t>(p[1]) << 8) |
         (static_cast<uint32_t>(p[2]) << 16);
}

inline uint32_t readLe32(const uint8_t* p) {
  return static_cast<uint32_t>(p[0]) |
         (static_cast<uint32_t>(p[1]) << 8) |
         (static_cast<uint32_t>(p[2]) << 16) |
         (static_cast<uint32_t>(p[3]) << 24);
}

inline int32_t readLe32Signed(const uint8_t* p) {
  return static_cast<int32_t>(readLe32(p));
}

bool controlTransfer(
  int fd,
  uint8_t bmRequestType,
  uint8_t bRequest,
  uint16_t wValue,
  uint16_t wIndex,
  void* data,
  uint16_t wLength,
  uint32_t timeoutMs = 250
) {
  if (fd < 0) return false;
  struct usbdevfs_ctrltransfer ctrl {};
  ctrl.bRequestType = bmRequestType;
  ctrl.bRequest = bRequest;
  ctrl.wValue = wValue;
  ctrl.wIndex = wIndex;
  ctrl.wLength = wLength;
  ctrl.timeout = timeoutMs;
  ctrl.data = data;
  int res = -1;
  do {
    res = ioctl(fd, USBDEVFS_CONTROL, &ctrl);
  } while (res < 0 && errno == EINTR);
  return res >= 0;
}

int controlTransferLen(
  int fd,
  uint8_t bmRequestType,
  uint8_t bRequest,
  uint16_t wValue,
  uint16_t wIndex,
  void* data,
  uint16_t wLength,
  uint32_t timeoutMs = 250
) {
  if (fd < 0) return -1;
  struct usbdevfs_ctrltransfer ctrl {};
  ctrl.bRequestType = bmRequestType;
  ctrl.bRequest = bRequest;
  ctrl.wValue = wValue;
  ctrl.wIndex = wIndex;
  ctrl.wLength = wLength;
  ctrl.timeout = timeoutMs;
  ctrl.data = data;
  int res = -1;
  do {
    res = ioctl(fd, USBDEVFS_CONTROL, &ctrl);
  } while (res < 0 && errno == EINTR);
  return res;
}

bool isSameRateFamily(uint32_t a, uint32_t b) {
  return (a % 44100 == 0) == (b % 44100 == 0);
}

void pushStandardRatesInRange(uint32_t minR, uint32_t maxR, std::vector<uint32_t>& out) {
  static constexpr uint32_t kStandardRates[] = {
    44100, 48000, 88200, 96000, 176400, 192000, 352800, 384000, 705600, 768000
  };
  for (uint32_t r : kStandardRates) {
    if (r >= minR && r <= maxR) {
      if (std::find(out.begin(), out.end(), r) == out.end()) {
        out.push_back(r);
      }
    }
  }
}

} // namespace

ParsedUsbAudioDevice parseUsbAudioDescriptors(const uint8_t* raw, size_t len) {
  ParsedUsbAudioDevice dev;
  if (!raw || len < 4) return dev;

  int currentClass = -1;
  int currentSubClass = -1;
  uint8_t currentProto = 0;
  uint8_t currentIface = 0;
  uint8_t currentAlt = 0;
  uint8_t currentNumEps = 0;

  bool buildingCandidate = false;
  AltSettingCandidate curCand{};
  uint8_t expectedSynchEp = 0;

  auto flushCandidate = [&]() {
    if (!buildingCandidate) return;
    buildingCandidate = false;
    if (
      curCand.formatPcmValid &&
      curCand.channels == 2 &&
      curCand.outEp != 0 &&
      curCand.maxPacketBytes >= 8 &&
      (curCand.subslotBytes == 2 || curCand.subslotBytes == 3 || curCand.subslotBytes == 4)
    ) {
      dev.playbackCandidates.push_back(curCand);
    }
  };

  size_t idx = 0;
  while (idx + 2 <= len) {
    uint8_t bLen = raw[idx];
    if (bLen < 2 || idx + bLen > len) break;
    uint8_t bType = raw[idx + 1];
    const uint8_t* d = raw + idx;

    if (bType == 0x02 /* CONFIGURATION */ && idx > 0) {
      // Stop after first configuration if rawDescriptors accidentally spans multiple configs
      // only if we already found candidates; otherwise continue scanning.
      if (!dev.playbackCandidates.empty()) {
        flushCandidate();
        break;
      }
    }

    if (bType == USB_DT_INTERFACE_CODE && bLen >= 9) {
      flushCandidate();
      currentIface = d[2];
      currentAlt = d[3];
      currentNumEps = d[4];
      currentClass = d[5];
      currentSubClass = d[6];
      currentProto = d[7];

      if (currentClass == USB_CLASS_AUDIO_CODE) {
        if (std::find(dev.allAudioInterfaces.begin(), dev.allAudioInterfaces.end(), currentIface) ==
            dev.allAudioInterfaces.end()) {
          dev.allAudioInterfaces.push_back(currentIface);
        }
        if (currentSubClass == USB_SUBCLASS_AUDIOCONTROL && dev.controlIfaceNum < 0) {
          dev.controlIfaceNum = static_cast<int>(currentIface);
          dev.controlProtocol = currentProto;
        } else if (currentSubClass == USB_SUBCLASS_AUDIOSTREAMING && currentAlt > 0 && currentNumEps >= 1) {
          buildingCandidate = true;
          curCand = AltSettingCandidate{};
          curCand.ifaceNum = currentIface;
          curCand.altSetting = currentAlt;
          curCand.protocol = currentProto;
          expectedSynchEp = 0;
        }
      }
    } else if (bType == kDescCsInterface && currentClass == USB_CLASS_AUDIO_CODE && bLen >= 4) {
      uint8_t subType = d[2];
      if (currentSubClass == USB_SUBCLASS_AUDIOCONTROL && currentProto == UAC_PROTO_V2) {
        if (subType == UAC2_AC_CLOCK_SOURCE && bLen >= 6) {
          ClockSourceDesc cs{};
          cs.clockId = d[3];
          cs.bmAttributes = d[4];
          cs.bmControls = d[5];
          dev.clockSources.push_back(cs);
        } else if (subType == UAC2_AC_CLOCK_SELECTOR && bLen >= 5) {
          ClockSelectorDesc sel{};
          sel.selectorId = d[3];
          uint8_t pins = d[4];
          for (uint8_t p = 0; p < pins && static_cast<size_t>(5 + p) < bLen; ++p) {
            sel.pinClockIds.push_back(d[5 + p]);
          }
          dev.clockSelectors.push_back(sel);
        } else if (subType == UAC_AC_INPUT_TERMINAL && bLen >= 17) {
          InputTerminalDesc it{};
          it.terminalId = d[3];
          it.terminalType = readLe16(d + 4);
          it.cSourceId = d[7];
          dev.inputTerminals.push_back(it);
        }
      } else if (currentSubClass == USB_SUBCLASS_AUDIOSTREAMING && buildingCandidate) {
        if (subType == UAC_AS_GENERAL) {
          if (currentProto == UAC_PROTO_V2 && bLen >= 16) {
            curCand.terminalLink = d[3];
            uint32_t bmFormats = readLe32(d + 6);
            curCand.channels = d[10];
            if ((bmFormats & 0x01u) != 0u) {
              curCand.formatPcmValid = true;
            }
          } else if (currentProto != UAC_PROTO_V2 && bLen >= 7) {
            curCand.terminalLink = d[3];
            uint16_t formatTag = readLe16(d + 5);
            if (formatTag == 0x0001u) {
              curCand.formatPcmValid = true;
            }
          }
        } else if (subType == UAC_FORMAT_TYPE) {
          uint8_t fmtType = d[3];
          if (fmtType == 0x01 /* FORMAT_TYPE_I */) {
            if (currentProto == UAC_PROTO_V2 && bLen >= 6) {
              curCand.subslotBytes = d[4];
              curCand.bitResolution = d[5];
            } else if (currentProto != UAC_PROTO_V2 && bLen >= 8) {
              curCand.channels = d[4];
              curCand.subslotBytes = d[5];
              curCand.bitResolution = d[6];
              uint8_t samType = d[7];
              if (samType == 0 && bLen >= 14) {
                curCand.continuousRate = true;
                curCand.minRate = readLe24(d + 8);
                curCand.maxRate = readLe24(d + 11);
                pushStandardRatesInRange(curCand.minRate, curCand.maxRate, curCand.discreteRates);
              } else {
                for (uint8_t r = 0; r < samType && static_cast<size_t>(8 + r * 3 + 3) <= bLen; ++r) {
                  uint32_t rate = readLe24(d + 8 + r * 3);
                  if (rate >= 8000 && rate <= 1536000) {
                    curCand.discreteRates.push_back(rate);
                  }
                }
              }
            }
          }
        }
      }
    } else if (bType == USB_DT_ENDPOINT_CODE && buildingCandidate && bLen >= 7) {
      uint8_t epAddr = d[2];
      uint8_t bmAttr = d[3];
      uint16_t rawMaxPkt = readLe16(d + 4);
      uint8_t bInterval = std::max<uint8_t>(1, d[6]);
      uint8_t xferType = bmAttr & 0x03u;
      if (xferType == 0x01 /* ISO */) {
        uint16_t baseSize = rawMaxPkt & 0x07FFu;
        uint16_t mult = 1u + ((rawMaxPkt >> 11) & 0x03u);
        uint16_t totalMaxPkt = static_cast<uint16_t>(std::min<uint32_t>(3072u, static_cast<uint32_t>(baseSize) * mult));
        if ((epAddr & 0x80u) == 0u) {
          curCand.outEp = epAddr;
          curCand.outInterval = bInterval;
          curCand.syncType = (bmAttr >> 2) & 0x03u;
          curCand.maxPacketBytes = totalMaxPkt;
          if (bLen >= 9) {
            expectedSynchEp = d[8];
          }
        } else {
          if (curCand.feedbackEp == 0 || epAddr == expectedSynchEp) {
            curCand.feedbackEp = epAddr;
            curCand.feedbackInterval = bInterval;
            curCand.feedbackMaxPacket = totalMaxPkt;
          }
        }
      }
    }

    idx += bLen;
  }

  flushCandidate();

  // Resolve UAC2 clockId for each candidate
  for (auto& cand : dev.playbackCandidates) {
    if (cand.protocol != UAC_PROTO_V2) continue;
    int resolvedClock = -1;
    uint8_t cSource = 0;
    for (const auto& it : dev.inputTerminals) {
      if (it.terminalId == cand.terminalLink) {
        cSource = it.cSourceId;
        break;
      }
    }
    if (cSource != 0) {
      for (const auto& cs : dev.clockSources) {
        if (cs.clockId == cSource) {
          resolvedClock = cs.clockId;
          break;
        }
      }
      if (resolvedClock < 0) {
        for (const auto& sel : dev.clockSelectors) {
          if (sel.selectorId == cSource && !sel.pinClockIds.empty()) {
            resolvedClock = sel.pinClockIds[0];
            break;
          }
        }
      }
    }
    if (resolvedClock < 0 && !dev.clockSources.empty()) {
      resolvedClock = dev.clockSources[0].clockId;
    }
    cand.clockId = resolvedClock;
  }

  return dev;
}

uint32_t packetsPerSecondForEndpoint(int usbSpeed, uint8_t bInterval, uint16_t maxPacketBytes) {
  uint8_t iv = std::clamp<uint8_t>(bInterval, 1, 10);
  // USB_SPEED_HIGH (3), USB_SPEED_WIRELESS (4), USB_SPEED_SUPER (5), USB_SPEED_SUPER_PLUS (6)
  bool hs = (usbSpeed >= 3) || (maxPacketBytes > 1023);
  uint32_t shift = static_cast<uint32_t>(iv - 1);
  if (hs) {
    uint32_t div = 1u << std::min<uint32_t>(shift, 9u);
    return std::max<uint32_t>(125u, 8000u / div);
  }
  uint32_t div = 1u << std::min<uint32_t>(shift, 6u);
  return std::max<uint32_t>(125u, 1000u / div);
}

uint32_t chooseRateForCandidate(
  const std::vector<uint32_t>& availableRates,
  uint32_t targetRateHz,
  bool allowContinuous,
  uint32_t minContinuous,
  uint32_t maxContinuous
) {
  if (allowContinuous && targetRateHz >= minContinuous && targetRateHz <= maxContinuous) {
    return targetRateHz;
  }
  if (availableRates.empty()) {
    return targetRateHz;
  }
  if (std::find(availableRates.begin(), availableRates.end(), targetRateHz) != availableRates.end()) {
    return targetRateHz;
  }

  std::vector<uint32_t> sorted = availableRates;
  std::sort(sorted.begin(), sorted.end());

  std::vector<uint32_t> sameFamily;
  for (uint32_t r : sorted) {
    if (isSameRateFamily(r, targetRateHz)) sameFamily.push_back(r);
  }
  const auto& pool = sameFamily.empty() ? sorted : sameFamily;
  for (uint32_t r : pool) {
    if (r >= targetRateHz) return r;
  }
  return pool.back();
}

int scoreCandidateForTarget(
  const AltSettingCandidate& c,
  int targetRateHz,
  int preferredBits,
  int usbSpeed
) {
  int score = 0;
  if (c.protocol == UAC_PROTO_V2) score += 200;

  // Prefer resolution matching preferredBits (without truncation)
  int clampedPref = std::clamp(preferredBits, 16, 32);
  if (c.bitResolution == clampedPref) {
    score += 500;
  } else if (c.bitResolution == 24 && clampedPref >= 24) {
    score += 450;
  } else if (c.bitResolution == 32 && clampedPref >= 24) {
    score += 430;
  } else if (c.bitResolution < clampedPref) {
    score += 200 + c.bitResolution * 4;
  } else {
    score += 300;
  }

  // Prefer packed S24_3LE (3B) cleanly when 24-bit is active, or 32-bit slot for 32-bit
  if (c.bitResolution == 24 && c.subslotBytes == 3 && clampedPref == 24) {
    score += 40;
  } else if (c.subslotBytes == 4 && clampedPref == 32) {
    score += 40;
  }

  uint32_t pps = packetsPerSecondForEndpoint(usbSpeed, c.outInterval, c.maxPacketBytes);
  uint32_t frameBytes = static_cast<uint32_t>(c.subslotBytes) * 2u;
  uint32_t worstFramesPerPkt = (static_cast<uint32_t>(targetRateHz) + pps - 1u) / pps + 1u;
  if (worstFramesPerPkt * frameBytes <= c.maxPacketBytes) {
    score += 1000;
  } else {
    score -= 2000;
  }

  if (c.syncType == 1 /* Async */) score += 25;
  if (c.feedbackEp != 0) score += 25;

  // Prefer exact rate support if known from descriptor
  if (c.continuousRate &&
      static_cast<uint32_t>(targetRateHz) >= c.minRate &&
      static_cast<uint32_t>(targetRateHz) <= c.maxRate) {
    score += 300;
  } else if (std::find(c.discreteRates.begin(), c.discreteRates.end(), static_cast<uint32_t>(targetRateHz)) !=
             c.discreteRates.end()) {
    score += 300;
  }

  return score;
}

double parseAndValidateFeedbackFramesPerPacket(
  const uint8_t* fbBuf,
  int fbBytes,
  double nominalFramesPerPacket,
  bool isHighSpeed,
  int packetsPerSec
) {
  if (!fbBuf || fbBytes < 3 || nominalFramesPerPacket <= 0.1 || packetsPerSec <= 0) {
    return -1.0;
  }
  double lo = nominalFramesPerPacket * 0.992;
  double hi = nominalFramesPerPacket * 1.008;

  if (isHighSpeed && fbBytes >= 4) {
    uint32_t raw32 = readLe32(fbBuf);
    double q16_16 = static_cast<double>(raw32) / 65536.0;
    // Some UAC2 devices express 16.16 in frames per 1ms SOF (divide by microframe factor),
    // while others report directly in frames per 125us packet. Match whichever fits strictly in +/-1.5%.
    if (q16_16 >= lo && q16_16 <= hi) return q16_16;
    double perMicro = q16_16 / (static_cast<double>(packetsPerSec) / 1000.0);
    if (perMicro >= lo && perMicro <= hi) return perMicro;
  }

  // Full-Speed 10.14 fixed point (3 bytes -> frames per 1ms packet)
  uint32_t raw24 = readLe24(fbBuf);
  double q10_14 = static_cast<double>(raw24) / 16384.0;
  if (q10_14 >= lo && q10_14 <= hi) return q10_14;
  if (packetsPerSec > 1000) {
    double scaled = q10_14 / (static_cast<double>(packetsPerSec) / 1000.0);
    if (scaled >= lo && scaled <= hi) return scaled;
  }
  return -1.0;
}

VesperUsbAudioEngine::~VesperUsbAudioEngine() {
  close();
}

std::vector<uint32_t> VesperUsbAudioEngine::queryUac2ClockRanges(int clockId) {
  std::vector<uint32_t> rates;
  if (fd_ < 0 || controlIface_ < 0 || clockId < 0) return rates;

  uint8_t buf[512];
  std::memset(buf, 0, sizeof(buf));
  uint16_t wIndex = static_cast<uint16_t>((clockId << 8) | (controlIface_ & 0xFF));
  int n = controlTransferLen(
    fd_,
    0xA1, // Class | Interface | IN
    0x02, // UAC2 RANGE
    0x0100, // CS_SAM_FREQ_CONTROL << 8
    wIndex,
    buf,
    sizeof(buf),
    250
  );
  if (n < 14) return rates;

  uint16_t numSub = readLe16(buf);
  size_t pos = 2;
  for (uint16_t i = 0; i < numSub && pos + 12 <= static_cast<size_t>(n); ++i) {
    int32_t minR = readLe32Signed(buf + pos);
    int32_t maxR = readLe32Signed(buf + pos + 4);
    int32_t resR = readLe32Signed(buf + pos + 8);
    pos += 12;
    if (minR <= 0 || maxR < minR) continue;
    if (minR == maxR || resR == 0) {
      uint32_t r = static_cast<uint32_t>(minR);
      if (std::find(rates.begin(), rates.end(), r) == rates.end()) rates.push_back(r);
    } else {
      pushStandardRatesInRange(static_cast<uint32_t>(minR), static_cast<uint32_t>(maxR), rates);
    }
  }
  std::sort(rates.begin(), rates.end());
  return rates;
}

bool VesperUsbAudioEngine::claimInterfaceExclusive(uint8_t ifaceNum, bool& detachedKernel) {
  detachedKernel = false;
  if (fd_ < 0) return false;

  struct usbdevfs_ioctl cmd {};
  cmd.ifno = static_cast<int>(ifaceNum);
  cmd.ioctl_code = USBDEVFS_DISCONNECT;
  cmd.data = nullptr;
  int disRes = ioctl(fd_, USBDEVFS_IOCTL, &cmd);
  if (disRes >= 0) {
    detachedKernel = true;
    VLOGI("Detached kernel driver (snd_usb_audio) from interface %u", ifaceNum);
  }

  unsigned int iface = static_cast<unsigned int>(ifaceNum);
  int claimRes = -1;
  do {
    claimRes = ioctl(fd_, USBDEVFS_CLAIMINTERFACE, &iface);
  } while (claimRes < 0 && errno == EINTR);

  if (claimRes >= 0) {
    cppClaimedIfaces_.push_back(ifaceNum);
    if (detachedKernel) kernelDetachedIfaces_.push_back(ifaceNum);
    return true;
  }

  // Fallback check: EBUSY happens if this exact fd already claimed it (e.g. controlIface claimed in Java)
  if (errno == EBUSY) {
    VLOGI("Interface %u already claimed on shared fd (ok)", ifaceNum);
    return true;
  }

  VLOGW("Failed to claim interface %u: errno=%d (%s)", ifaceNum, errno, std::strerror(errno));
  return false;
}

void VesperUsbAudioEngine::releaseClaimedInterfaces() {
  if (fd_ < 0) {
    cppClaimedIfaces_.clear();
    kernelDetachedIfaces_.clear();
    return;
  }
  for (uint8_t ifaceNum : cppClaimedIfaces_) {
    unsigned int iface = static_cast<unsigned int>(ifaceNum);
    ioctl(fd_, USBDEVFS_RELEASEINTERFACE, &iface);
  }
  for (uint8_t ifaceNum : kernelDetachedIfaces_) {
    struct usbdevfs_ioctl cmd {};
    cmd.ifno = static_cast<int>(ifaceNum);
    cmd.ioctl_code = USBDEVFS_CONNECT;
    cmd.data = nullptr;
    ioctl(fd_, USBDEVFS_IOCTL, &cmd);
  }
  cppClaimedIfaces_.clear();
  kernelDetachedIfaces_.clear();
}

bool VesperUsbAudioEngine::setInterfaceAlt(uint8_t ifaceNum, uint8_t altSetting) {
  if (fd_ < 0) return false;
  struct usbdevfs_setinterface si {};
  si.interface = ifaceNum;
  si.altsetting = altSetting;
  int res = -1;
  do {
    res = ioctl(fd_, USBDEVFS_SETINTERFACE, &si);
  } while (res < 0 && errno == EINTR);
  if (res < 0) {
    VLOGW("USBDEVFS_SETINTERFACE(%u, %u) failed: %d", ifaceNum, altSetting, errno);
    return false;
  }
  return true;
}

bool VesperUsbAudioEngine::programSampleRate(
  const AltSettingCandidate& cand,
  uint32_t rateHz,
  bool& rateConfirmed
) {
  rateConfirmed = false;
  if (cand.protocol == UAC_PROTO_V2) {
    if (controlIface_ < 0 || cand.clockId < 0) return true;
    uint8_t payload[4] = {
      static_cast<uint8_t>(rateHz & 0xFFu),
      static_cast<uint8_t>((rateHz >> 8) & 0xFFu),
      static_cast<uint8_t>((rateHz >> 16) & 0xFFu),
      static_cast<uint8_t>((rateHz >> 24) & 0xFFu)
    };
    uint16_t wIndex = static_cast<uint16_t>((cand.clockId << 8) | (controlIface_ & 0xFF));
    bool ok = controlTransfer(fd_, 0x21, 0x01 /* SET_CUR */, 0x0100, wIndex, payload, 4, 300);
    if (!ok) {
      VLOGW("UAC2 SET_CUR clockId=%d rate=%u failed (errno=%d)", cand.clockId, rateHz, errno);
      return false;
    }
    uint8_t readBack[4] = {0, 0, 0, 0};
    if (controlTransfer(fd_, 0xA1, 0x01 /* GET_CUR */, 0x0100, wIndex, readBack, 4, 200)) {
      uint32_t actual = readLe32(readBack);
      if (actual == rateHz) rateConfirmed = true;
    } else {
      rateConfirmed = true;
    }
    return true;
  }

  // UAC1: EP_SAMPLING_FREQ_CONTROL (3 bytes LE to isochronous OUT endpoint)
  if (cand.discreteRates.size() == 1 && cand.discreteRates[0] == rateHz && !cand.continuousRate) {
    // Fixed-rate UAC1 dongles often omit SET_CUR and stall if sent
    rateConfirmed = true;
    return true;
  }
  uint8_t payload[3] = {
    static_cast<uint8_t>(rateHz & 0xFFu),
    static_cast<uint8_t>((rateHz >> 8) & 0xFFu),
    static_cast<uint8_t>((rateHz >> 16) & 0xFFu)
  };
  bool ok = controlTransfer(fd_, 0x22, 0x01 /* SET_CUR */, 0x0100, cand.outEp, payload, 3, 250);
  rateConfirmed = ok;
  // Many single-crystal UAC1 dongles work fine at their listed rate even if SET_CUR isn't implemented
  return ok || std::find(cand.discreteRates.begin(), cand.discreteRates.end(), rateHz) != cand.discreteRates.end();
}

OpenUsbResult VesperUsbAudioEngine::openAndStart(
  int fd,
  const uint8_t* rawDescriptors,
  size_t rawLen,
  int targetRateHz,
  int preferredBits,
  int bufferMs,
  int alreadyClaimedControlIface
) {
  close();

  OpenUsbResult out{};
  if (fd < 0 || !rawDescriptors || rawLen < 12) {
    out.error = "Invalid USB file descriptor or empty descriptors";
    return out;
  }

  ParsedUsbAudioDevice parsed = parseUsbAudioDescriptors(rawDescriptors, rawLen);
  if (parsed.playbackCandidates.empty()) {
    out.error = "No UAC1/UAC2 stereo PCM OUT streaming alt-setting found";
    return out;
  }

  fd_ = fd;
  controlIface_ = parsed.controlIfaceNum;

  int speed = ioctl(fd_, USBDEVFS_GET_SPEED, 0);
  if (speed <= 0) {
    speed = (parsed.controlProtocol == UAC_PROTO_V2) ? 3 : 2;
  }
  isHighSpeed_ = (speed >= 3);

  // Claim AudioControl interface if not already claimed by UsbUacHardwareController
  bool anyDetached = false;
  if (controlIface_ >= 0 && controlIface_ != alreadyClaimedControlIface) {
    bool det = false;
    claimInterfaceExclusive(static_cast<uint8_t>(controlIface_), det);
    anyDetached = anyDetached || det;
  } else if (controlIface_ >= 0) {
    // Kotlin claimed control interface with force=true (which detaches snd_usb_audio)
    anyDetached = true;
  }

  // Query UAC2 Clock Source supported frequency ranges before scoring candidates
  for (auto& cand : parsed.playbackCandidates) {
    if (cand.protocol == UAC_PROTO_V2 && cand.clockId >= 0) {
      auto queried = queryUac2ClockRanges(cand.clockId);
      if (!queried.empty()) {
        cand.discreteRates = std::move(queried);
      }
    }
  }

  // Sort candidates by fitness score for requested rate & bit depth
  std::sort(
    parsed.playbackCandidates.begin(),
    parsed.playbackCandidates.end(),
    [targetRateHz, preferredBits, speed](const AltSettingCandidate& a, const AltSettingCandidate& b) {
      return scoreCandidateForTarget(a, targetRateHz, preferredBits, speed) >
             scoreCandidateForTarget(b, targetRateHz, preferredBits, speed);
    }
  );

  // Try candidates in priority order
  for (const auto& cand : parsed.playbackCandidates) {
    // Claim ALL AudioStreaming interfaces exclusively so Android HAL / other apps stay locked out
    bool detStream = false;
    if (!claimInterfaceExclusive(cand.ifaceNum, detStream)) {
      continue;
    }
    anyDetached = anyDetached || detStream;

    for (uint8_t otherIface : parsed.allAudioInterfaces) {
      if (static_cast<int>(otherIface) == controlIface_ ||
          otherIface == cand.ifaceNum ||
          static_cast<int>(otherIface) == alreadyClaimedControlIface) {
        continue;
      }
      bool extraDet = false;
      claimInterfaceExclusive(otherIface, extraDet);
      anyDetached = anyDetached || extraDet;
    }

    uint32_t chosenRate = chooseRateForCandidate(
      cand.discreteRates,
      static_cast<uint32_t>(std::max(8000, targetRateHz)),
      cand.continuousRate,
      cand.minRate,
      cand.maxRate
    );

    uint32_t pps = packetsPerSecondForEndpoint(speed, cand.outInterval, cand.maxPacketBytes);
    uint32_t frameBytes = static_cast<uint32_t>(cand.subslotBytes) * 2u;
    // Clamp chosenRate down cleanly if maxPacketBytes cannot hold target rate at this speed
    while (chosenRate > 48000u &&
           (((chosenRate + pps - 1u) / pps + 1u) * frameBytes) > cand.maxPacketBytes) {
      chosenRate /= 2u;
    }

    if (!setInterfaceAlt(cand.ifaceNum, cand.altSetting)) {
      continue;
    }

    bool confirmed = false;
    if (!programSampleRate(cand, chosenRate, confirmed)) {
      // Retry at 48000 Hz standard fallback rate if requested rate failed
      if (chosenRate != 48000u && programSampleRate(cand, 48000u, confirmed)) {
        chosenRate = 48000u;
      } else {
        setInterfaceAlt(cand.ifaceNum, 0);
        continue;
      }
    }

    // Success! Configure streaming pipeline parameters
    streamingIface_ = cand.ifaceNum;
    activeAltSetting_ = cand.altSetting;
    outEp_ = cand.outEp;
    feedbackEp_ = cand.feedbackEp;
    uacVersion_ = (cand.protocol == UAC_PROTO_V2) ? 2 : 1;
    clockId_ = cand.clockId;
    sampleRateHz_ = chosenRate;
    bytesPerSample_ = cand.subslotBytes;
    frameBytes_ = static_cast<int>(frameBytes);
    maxPacketBytes_ = cand.maxPacketBytes;
    packetsPerSec_ = static_cast<int>(pps);

    int clampedBufMs = std::clamp(bufferMs, 20, 120);
    if (packetsPerSec_ >= 4000) {
      packetsPerUrb_ = 32; // 4 ms per URB at 8kHz microframes
      numUrbs_ = std::clamp((clampedBufMs + 3) / 4, 12, 20); // >= 48ms in-flight for heavy background apps
    } else {
      packetsPerUrb_ = 8;  // 8 ms per URB at 1kHz frames
      numUrbs_ = std::clamp((clampedBufMs + 7) / 8, 6, 10);  // >= 48ms in-flight for heavy background apps
    }
    int urbWindowMs = std::max(48, (packetsPerUrb_ * numUrbs_ * 1000) / std::max(1, packetsPerSec_));
    size_t ringMs = static_cast<size_t>(std::max(1200, clampedBufMs * 16));
    bufferCapacityMs_.store(urbWindowMs + static_cast<int>(ringMs));

    size_t ringBytes = (static_cast<size_t>(sampleRateHz_) * static_cast<size_t>(frameBytes_) * ringMs) / 1000u;
    ringBytes = std::max<size_t>(131072u, ringBytes);
    // Align cleanly to frame boundary
    ringBytes -= (ringBytes % static_cast<size_t>(frameBytes_));

    {
      std::lock_guard<std::mutex> lk(ringMutex_);
      ringBuf_.assign(ringBytes, 0);
      ringReadPos_ = 0;
      ringWritePos_ = 0;
      ringFillBytes_ = 0;
    }

    framesWrittenToRing_.store(0);
    framesCompleted_.store(0);
    underrunCount_.store(0);
    stopRequested_.store(false);
    paused_.store(false);
    resetAccumRequested_.store(true);
    open_.store(true);

    workerThread_ = std::thread(&VesperUsbAudioEngine::urbWorkerLoop, this);

    out.ok = true;
    out.sampleRateHz = static_cast<int>(sampleRateHz_);
    out.bitResolution = cand.bitResolution;
    out.bytesPerSample = bytesPerSample_;
    out.channels = 2;
    out.uacVersion = uacVersion_;
    out.ifaceNum = streamingIface_;
    out.altSetting = activeAltSetting_;
    out.outEp = outEp_;
    out.feedbackEp = feedbackEp_;
    out.maxPacketBytes = maxPacketBytes_;
    out.packetsPerSec = packetsPerSec_;
    out.kernelDetached = anyDetached;
    out.isHighSpeed = isHighSpeed_;
    for (uint32_t r : cand.discreteRates) {
      out.supportedRates.push_back(static_cast<int>(r));
    }
    VLOGI(
      "Opened Direct USB UAC%d: %uHz %dbit (%dB/ch) iface=%u alt=%u ep=0x%02x fb=0x%02x maxPkt=%d pps=%d detached=%d",
      uacVersion_, sampleRateHz_, cand.bitResolution, bytesPerSample_, streamingIface_, activeAltSetting_,
      outEp_, feedbackEp_, maxPacketBytes_, packetsPerSec_, anyDetached ? 1 : 0
    );
    return out;
  }

  releaseClaimedInterfaces();
  fd_ = -1;
  out.error = "Unable to set active USB AudioStreaming alt-setting or sample rate";
  return out;
}

int VesperUsbAudioEngine::writePcm(const uint8_t* data, int offset, int lengthBytes) {
  if (!open_.load() || stopRequested_.load() || !data || lengthBytes <= 0 || offset < 0) {
    return -1;
  }
  if (paused_.load()) {
    return 0;
  }
  const int alignedLen = lengthBytes - (lengthBytes % frameBytes_);
  if (alignedLen <= 0) return 0;

  std::unique_lock<std::mutex> lk(ringMutex_);
  int totalWritten = 0;
  while (totalWritten < alignedLen && open_.load() && !stopRequested_.load() && !paused_.load()) {
    size_t cap = ringBuf_.size();
    size_t freeBytes = (cap > ringFillBytes_) ? (cap - ringFillBytes_) : 0u;
    freeBytes -= (freeBytes % static_cast<size_t>(frameBytes_));

    if (freeBytes == 0) {
      ringNotFullCv_.wait_for(lk, std::chrono::milliseconds(15));
      continue;
    }

    size_t remaining = static_cast<size_t>(alignedLen - totalWritten);
    size_t toWrite = std::min(freeBytes, remaining);
    size_t firstPart = std::min(toWrite, cap - ringWritePos_);
    std::memcpy(ringBuf_.data() + ringWritePos_, data + offset + totalWritten, firstPart);
    if (toWrite > firstPart) {
      std::memcpy(ringBuf_.data(), data + offset + totalWritten + firstPart, toWrite - firstPart);
    }
    ringWritePos_ = (ringWritePos_ + toWrite) % cap;
    ringFillBytes_ += toWrite;
    totalWritten += static_cast<int>(toWrite);
    framesWrittenToRing_.fetch_add(static_cast<int64_t>(toWrite / static_cast<size_t>(frameBytes_)));
    ringHasDataCv_.notify_one();
  }
  return totalWritten;
}

void VesperUsbAudioEngine::setPaused(bool p) {
  paused_.store(p);
  {
    std::lock_guard<std::mutex> lk(ringMutex_);
    if (p) {
      // Clear stale queued PCM on pause so resume never replays pre-pause tail;
      // flush/seek cleanly resets frames via decode loop.
      ringReadPos_ = 0;
      ringWritePos_ = 0;
      ringFillBytes_ = 0;
    }
  }
  ringNotFullCv_.notify_all();
  ringHasDataCv_.notify_all();
}

void VesperUsbAudioEngine::flush() {
  {
    std::lock_guard<std::mutex> lk(ringMutex_);
    ringReadPos_ = 0;
    ringWritePos_ = 0;
    ringFillBytes_ = 0;
  }
  framesWrittenToRing_.store(0);
  framesCompleted_.store(0);
  resetAccumRequested_.store(true);
  ringNotFullCv_.notify_all();
  ringHasDataCv_.notify_all();
}

int VesperUsbAudioEngine::getBufferFillMs() const {
  if (!open_.load() || sampleRateHz_ == 0 || frameBytes_ <= 0) return 0;
  std::lock_guard<std::mutex> lk(ringMutex_);
  int64_t fillFrames = static_cast<int64_t>(ringFillBytes_) / frameBytes_;
  return static_cast<int>((fillFrames * 1000L) / static_cast<int64_t>(sampleRateHz_));
}

void VesperUsbAudioEngine::close() {
  if (!open_.exchange(false)) {
    return;
  }
  stopRequested_.store(true);
  ringNotFullCv_.notify_all();
  ringHasDataCv_.notify_all();

  if (workerThread_.joinable()) {
    workerThread_.join();
  }

  if (fd_ >= 0) {
    setInterfaceAlt(streamingIface_, 0);
    releaseClaimedInterfaces();
  }
  fd_ = -1;
}

void setJavaVmForAudioPriority(void* vm) {
#ifdef __ANDROID__
  g_javaVm.store(static_cast<JavaVM*>(vm));
#else
  (void)vm;
#endif
}

void VesperUsbAudioEngine::urbWorkerLoop() {
#ifdef __ANDROID__
  boostNativeThreadUrgentAudio();
#endif

  const size_t urbStructSize =
    sizeof(struct usbdevfs_urb) + static_cast<size_t>(packetsPerUrb_) * sizeof(struct usbdevfs_iso_packet_desc);
  const size_t maxUrbBufBytes = static_cast<size_t>(packetsPerUrb_) * static_cast<size_t>(maxPacketBytes_);

  struct UrbSlot {
    struct usbdevfs_urb* urb = nullptr;
    std::vector<uint8_t> data;
    int32_t queuedAudioFrames = 0;
    bool inFlight = false;
  };

  std::vector<UrbSlot> outSlots(static_cast<size_t>(numUrbs_));
  for (size_t i = 0; i < outSlots.size(); ++i) {
    outSlots[i].urb = static_cast<struct usbdevfs_urb*>(std::calloc(1, urbStructSize));
    outSlots[i].data.assign(maxUrbBufBytes, 0);
  }

  // Optional async feedback IN URB
  struct usbdevfs_urb* fbUrb = nullptr;
  std::vector<uint8_t> fbBuf(16, 0);
  bool fbInFlight = false;
  const int fbPackets = 1;
  if (feedbackEp_ != 0) {
    size_t fbStructSize =
      sizeof(struct usbdevfs_urb) + static_cast<size_t>(fbPackets) * sizeof(struct usbdevfs_iso_packet_desc);
    fbUrb = static_cast<struct usbdevfs_urb*>(std::calloc(1, fbStructSize));
  }

  const double nominalFramesPerPkt = static_cast<double>(sampleRateHz_) / static_cast<double>(packetsPerSec_);
  double activeFramesPerPkt = nominalFramesPerPkt;
  double accum = 0.0;
  bool preRollStarted = false;
  bool lastUrbHadUnderrun = false;

  // Apply tiny linear fade on PCM edges to eliminate clicks/pops during underrun transitions
  auto applyEdgeRamp = [&](uint8_t* ptr, size_t numFrames, bool fadeIn) {
    if (numFrames == 0 || bytesPerSample_ <= 0) return;
    const size_t rampFrames = std::min<size_t>(numFrames, 12u);
    for (size_t i = 0; i < rampFrames; ++i) {
      double g = fadeIn
        ? (static_cast<double>(i + 1) / static_cast<double>(rampFrames))
        : (static_cast<double>(rampFrames - 1 - i) / static_cast<double>(rampFrames));
      size_t frameIdx = fadeIn ? i : (numFrames - rampFrames + i);
      uint8_t* fp = ptr + frameIdx * static_cast<size_t>(frameBytes_);
      for (int ch = 0; ch < 2; ++ch) {
        uint8_t* sp = fp + ch * bytesPerSample_;
        if (bytesPerSample_ == 2) {
          int16_t s = static_cast<int16_t>(static_cast<uint16_t>(sp[0]) | (static_cast<uint16_t>(sp[1]) << 8));
          int16_t scaled = static_cast<int16_t>(std::llround(static_cast<double>(s) * g));
          sp[0] = static_cast<uint8_t>(scaled & 0xFF);
          sp[1] = static_cast<uint8_t>((scaled >> 8) & 0xFF);
        } else if (bytesPerSample_ == 3) {
          int32_t s = static_cast<int32_t>(
            static_cast<uint32_t>(sp[0]) |
            (static_cast<uint32_t>(sp[1]) << 8) |
            (static_cast<uint32_t>(sp[2]) << 16)
          );
          if (s & 0x00800000) s |= 0xFF000000;
          int32_t scaled = static_cast<int32_t>(std::llround(static_cast<double>(s) * g));
          sp[0] = static_cast<uint8_t>(scaled & 0xFF);
          sp[1] = static_cast<uint8_t>((scaled >> 8) & 0xFF);
          sp[2] = static_cast<uint8_t>((scaled >> 16) & 0xFF);
        } else if (bytesPerSample_ == 4) {
          int32_t s = readLe32Signed(sp);
          int32_t scaled = static_cast<int32_t>(std::llround(static_cast<double>(s) * g));
          sp[0] = static_cast<uint8_t>(scaled & 0xFF);
          sp[1] = static_cast<uint8_t>((scaled >> 8) & 0xFF);
          sp[2] = static_cast<uint8_t>((scaled >> 16) & 0xFF);
          sp[3] = static_cast<uint8_t>((scaled >> 24) & 0xFF);
        }
      }
    }
  };

  auto fillAndSubmitOutUrb = [&](UrbSlot& slot) -> bool {
    if (!slot.urb || stopRequested_.load() || paused_.load() || fd_ < 0) return false;
    if (resetAccumRequested_.exchange(false)) {
      accum = 0.0;
      preRollStarted = false;
      lastUrbHadUnderrun = false;
      activeFramesPerPkt = nominalFramesPerPkt;
    }

    struct usbdevfs_urb* urb = slot.urb;
    std::memset(urb, 0, urbStructSize);
    urb->type = USBDEVFS_URB_TYPE_ISO;
    urb->endpoint = outEp_;
    urb->flags = USBDEVFS_URB_ISO_ASAP;
    urb->buffer = slot.data.data();
    urb->number_of_packets = packetsPerUrb_;
    urb->usercontext = &slot;

    const int maxFramesPerPkt = std::max(1, maxPacketBytes_ / std::max(1, frameBytes_));
    size_t byteCursor = 0;
    int32_t audioFramesInThisUrb = 0;
    bool hadGapInUrb = false;

    std::unique_lock<std::mutex> lk(ringMutex_);
    for (int p = 0; p < packetsPerUrb_; ++p) {
      accum += activeFramesPerPkt;
      int nFrames = static_cast<int>(std::floor(accum + 1e-9));
      if (nFrames > maxFramesPerPkt) {
        nFrames = maxFramesPerPkt;
        accum = std::min(accum, static_cast<double>(nFrames));
      }
      accum -= static_cast<double>(nFrames);
      if (nFrames < 0) nFrames = 0;

      size_t pktBytes = static_cast<size_t>(nFrames) * static_cast<size_t>(frameBytes_);
      size_t avail = ringFillBytes_ - (ringFillBytes_ % static_cast<size_t>(frameBytes_));
      if (avail >= pktBytes && pktBytes > 0) {
        size_t cap = ringBuf_.size();
        size_t firstPart = std::min(pktBytes, cap - ringReadPos_);
        std::memcpy(slot.data.data() + byteCursor, ringBuf_.data() + ringReadPos_, firstPart);
        if (pktBytes > firstPart) {
          std::memcpy(slot.data.data() + byteCursor + firstPart, ringBuf_.data(), pktBytes - firstPart);
        }
        ringReadPos_ = (ringReadPos_ + pktBytes) % cap;
        ringFillBytes_ -= pktBytes;
        if (lastUrbHadUnderrun) {
          applyEdgeRamp(slot.data.data() + byteCursor, static_cast<size_t>(nFrames), true);
          lastUrbHadUnderrun = false;
        }
        audioFramesInThisUrb += nFrames;
        preRollStarted = true;
      } else if (avail >= static_cast<size_t>(frameBytes_) && pktBytes > 0) {
        // Drain partial packet frames cleanly with micro-fade-out instead of dropping to hard zero click
        size_t cap = ringBuf_.size();
        size_t copyBytes = std::min(avail, pktBytes);
        size_t copyFrames = copyBytes / static_cast<size_t>(frameBytes_);
        copyBytes = copyFrames * static_cast<size_t>(frameBytes_);
        size_t firstPart = std::min(copyBytes, cap - ringReadPos_);
        std::memcpy(slot.data.data() + byteCursor, ringBuf_.data() + ringReadPos_, firstPart);
        if (copyBytes > firstPart) {
          std::memcpy(slot.data.data() + byteCursor + firstPart, ringBuf_.data(), copyBytes - firstPart);
        }
        ringReadPos_ = (ringReadPos_ + copyBytes) % cap;
        ringFillBytes_ -= copyBytes;
        applyEdgeRamp(slot.data.data() + byteCursor, copyFrames, false);
        if (pktBytes > copyBytes) {
          std::memset(slot.data.data() + byteCursor + copyBytes, 0, pktBytes - copyBytes);
        }
        audioFramesInThisUrb += static_cast<int32_t>(copyFrames);
        preRollStarted = true;
        hadGapInUrb = true;
        lastUrbHadUnderrun = true;
      } else {
        // Not enough PCM buffered right now: emit silent zero frames cleanly to hold ISO timing lock
        if (pktBytes > 0) {
          std::memset(slot.data.data() + byteCursor, 0, pktBytes);
        }
        if (preRollStarted) {
          hadGapInUrb = true;
          lastUrbHadUnderrun = true;
        }
      }

      urb->iso_frame_desc[p].length = static_cast<unsigned int>(pktBytes);
      byteCursor += pktBytes;
    }
    lk.unlock();
    ringNotFullCv_.notify_one();

    if (hadGapInUrb && audioFramesInThisUrb == 0) {
      underrunCount_.fetch_add(1);
    }

    urb->buffer_length = static_cast<int>(byteCursor);
    slot.queuedAudioFrames = audioFramesInThisUrb;

    int res = -1;
    do {
      res = ioctl(fd_, USBDEVFS_SUBMITURB, urb);
    } while (res < 0 && errno == EINTR);
    if (res < 0) {
      VLOGW("USBDEVFS_SUBMITURB OUT failed: errno=%d (%s)", errno, std::strerror(errno));
      slot.inFlight = false;
      return false;
    }
    slot.inFlight = true;
    return true;
  };

  auto submitFbUrb = [&]() -> bool {
    if (!fbUrb || fbInFlight || stopRequested_.load() || paused_.load() || fd_ < 0) return false;
    size_t fbStructSize =
      sizeof(struct usbdevfs_urb) + static_cast<size_t>(fbPackets) * sizeof(struct usbdevfs_iso_packet_desc);
    std::memset(fbUrb, 0, fbStructSize);
    fbUrb->type = USBDEVFS_URB_TYPE_ISO;
    fbUrb->endpoint = feedbackEp_;
    fbUrb->flags = USBDEVFS_URB_ISO_ASAP;
    fbUrb->buffer = fbBuf.data();
    fbUrb->buffer_length = isHighSpeed_ ? 4 : 3;
    fbUrb->number_of_packets = fbPackets;
    fbUrb->usercontext = fbUrb;
    fbUrb->iso_frame_desc[0].length = static_cast<unsigned int>(fbUrb->buffer_length);

    int res = -1;
    do {
      res = ioctl(fd_, USBDEVFS_SUBMITURB, fbUrb);
    } while (res < 0 && errno == EINTR);
    if (res >= 0) {
      fbInFlight = true;
      return true;
    }
    return false;
  };

  auto discardAndDrainAllUrbs = [&]() {
    for (auto& s : outSlots) {
      if (s.inFlight && s.urb && fd_ >= 0) {
        ioctl(fd_, USBDEVFS_DISCARDURB, s.urb);
      }
    }
    if (fbInFlight && fbUrb && fd_ >= 0) {
      ioctl(fd_, USBDEVFS_DISCARDURB, fbUrb);
    }
    for (int attempt = 0; attempt < 64 && fd_ >= 0; ++attempt) {
      bool any = fbInFlight;
      for (const auto& s : outSlots) {
        if (s.inFlight) any = true;
      }
      if (!any) break;
      void* reapedPtr = nullptr;
      int r = ioctl(fd_, USBDEVFS_REAPURBNDELAY, &reapedPtr);
      if (r < 0) {
        if (errno == ENODEV || errno == EBADF || errno == ESHUTDOWN) break;
        std::this_thread::sleep_for(std::chrono::milliseconds(1));
        continue;
      }
      if (reapedPtr == fbUrb) {
        fbInFlight = false;
      } else {
        for (auto& s : outSlots) {
          if (reapedPtr == s.urb) {
            s.inFlight = false;
            break;
          }
        }
      }
    }
    for (auto& s : outSlots) s.inFlight = false;
    fbInFlight = false;
  };

  bool interfaceActive = true;

  const size_t preRollTargetBytes = std::min<size_t>(
    ringBuf_.size() / 4,
    std::max<size_t>(static_cast<size_t>(frameBytes_) * 512u,
                     (static_cast<size_t>(sampleRateHz_) * static_cast<size_t>(frameBytes_) * 120u) / 1000u)
  );

  // Initial pre-roll wait (up to 180ms) so first URBs start solidly filled without opening pops
  {
    std::unique_lock<std::mutex> lk(ringMutex_);
    auto deadline = std::chrono::steady_clock::now() + std::chrono::milliseconds(180);
    while (ringFillBytes_ < preRollTargetBytes && !stopRequested_.load() && !paused_.load()) {
      if (ringHasDataCv_.wait_until(lk, deadline) == std::cv_status::timeout) break;
    }
  }

  int activeSubmitted = 0;
  for (auto& s : outSlots) {
    if (!fillAndSubmitOutUrb(s)) {
      if (activeSubmitted >= 4 && (errno == ENOMEM || errno == EINVAL)) {
        VLOGW("Kernel capped in-flight ISO URBs at %d (continuing safely)", activeSubmitted);
        break;
      }
      break;
    }
    activeSubmitted++;
  }
  submitFbUrb();

  while (!stopRequested_.load()) {
    if (paused_.load()) {
      discardAndDrainAllUrbs();
      if (interfaceActive && fd_ >= 0) {
        setInterfaceAlt(streamingIface_, 0);
        interfaceActive = false;
      }
      {
        std::unique_lock<std::mutex> lk(ringMutex_);
        while (paused_.load() && !stopRequested_.load()) {
          ringHasDataCv_.wait_for(lk, std::chrono::milliseconds(80));
        }
      }
      if (stopRequested_.load()) break;

      // Resume: re-enable active alt setting and sample rate clock
      if (fd_ >= 0) {
        setInterfaceAlt(streamingIface_, activeAltSetting_);
        AltSettingCandidate resumeCand{};
        resumeCand.protocol = (uacVersion_ == 2) ? UAC_PROTO_V2 : 0x00;
        resumeCand.clockId = clockId_;
        resumeCand.outEp = outEp_;
        bool confirmed = false;
        programSampleRate(resumeCand, sampleRateHz_, confirmed);
        interfaceActive = true;
      }
      resetAccumRequested_.store(true);
      {
        std::unique_lock<std::mutex> lk(ringMutex_);
        auto deadline = std::chrono::steady_clock::now() + std::chrono::milliseconds(180);
        while (ringFillBytes_ < preRollTargetBytes && !stopRequested_.load() && !paused_.load()) {
          if (ringHasDataCv_.wait_until(lk, deadline) == std::cv_status::timeout) break;
        }
      }
      int resumedSubmitted = 0;
      for (auto& s : outSlots) {
        if (!fillAndSubmitOutUrb(s)) {
          if (resumedSubmitted >= 4 && (errno == ENOMEM || errno == EINVAL)) break;
          break;
        }
        resumedSubmitted++;
      }
      submitFbUrb();
      continue;
    }

    struct pollfd pfd {};
    pfd.fd = fd_;
    pfd.events = POLLOUT;
    int pollRes = poll(&pfd, 1, 20);
    if (pollRes < 0) {
      if (errno == EINTR) continue;
      break;
    }
    if (pfd.revents & (POLLERR | POLLHUP | POLLNVAL)) {
      VLOGW("USB device fd hangup/error during poll (revents=0x%x)", pfd.revents);
      break;
    }

    bool deviceGone = false;
    while (!stopRequested_.load() && !paused_.load()) {
      void* reapedPtr = nullptr;
      int reapRes = ioctl(fd_, USBDEVFS_REAPURBNDELAY, &reapedPtr);
      if (reapRes < 0) {
        if (errno == EAGAIN) break;
        if (errno == EINTR) continue;
        if (errno == ENODEV || errno == ESHUTDOWN || errno == EBADF) {
          deviceGone = true;
        }
        break;
      }

      if (reapedPtr == fbUrb) {
        fbInFlight = false;
        if (fbUrb && fbUrb->status == 0 && fbUrb->iso_frame_desc[0].status == 0) {
          double fbRate = parseAndValidateFeedbackFramesPerPacket(
            fbBuf.data(),
            static_cast<int>(fbUrb->iso_frame_desc[0].actual_length),
            nominalFramesPerPkt,
            isHighSpeed_,
            packetsPerSec_
          );
          if (fbRate > 0.0) {
            double smoothed = activeFramesPerPkt * 0.90 + fbRate * 0.10;
            activeFramesPerPkt = std::clamp(
              smoothed,
              nominalFramesPerPkt * 0.995,
              nominalFramesPerPkt * 1.005
            );
          }
        }
        submitFbUrb();
      } else {
        for (auto& s : outSlots) {
          if (reapedPtr == s.urb) {
            s.inFlight = false;
            if (s.queuedAudioFrames > 0) {
              framesCompleted_.fetch_add(s.queuedAudioFrames);
            }
            if (!fillAndSubmitOutUrb(s)) {
              deviceGone = (errno == ENODEV || errno == ESHUTDOWN || errno == EBADF);
            }
            break;
          }
        }
        if (deviceGone) break;
      }
    }

    if (deviceGone) break;

    // Recover any URB slot that temporarily dropped out on transient submit error
    for (auto& s : outSlots) {
      if (!s.inFlight && !stopRequested_.load() && !paused_.load()) {
        if (!fillAndSubmitOutUrb(s)) {
          if (errno == ENODEV || errno == ESHUTDOWN || errno == EBADF) {
            deviceGone = true;
          }
          break;
        }
      }
    }
    if (deviceGone) break;
  }

  discardAndDrainAllUrbs();

  for (auto& s : outSlots) {
    if (s.urb) {
      std::free(s.urb);
      s.urb = nullptr;
    }
  }
  if (fbUrb) {
    std::free(fbUrb);
    fbUrb = nullptr;
  }
}

} // namespace vesper::usb
