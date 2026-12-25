#pragma once

#include <atomic>
#include <condition_variable>
#include <cstdint>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

namespace vesper::usb {

struct ClockSourceDesc {
  uint8_t clockId = 0;
  uint8_t bmAttributes = 0;
  uint8_t bmControls = 0;
};

struct ClockSelectorDesc {
  uint8_t selectorId = 0;
  std::vector<uint8_t> pinClockIds;
};

struct InputTerminalDesc {
  uint8_t terminalId = 0;
  uint16_t terminalType = 0;
  uint8_t cSourceId = 0;
};

struct AltSettingCandidate {
  uint8_t ifaceNum = 0;
  uint8_t altSetting = 0;
  uint8_t protocol = 0; // 0x20 = UAC2, 0x00 = UAC1
  uint8_t terminalLink = 0;
  uint8_t channels = 0;
  uint8_t subslotBytes = 0;   // 2, 3 (S24_3LE), 4 (S32_LE / S24_LE)
  uint8_t bitResolution = 0;  // 16, 24, 32
  uint8_t outEp = 0;
  uint8_t outInterval = 1;
  uint8_t syncType = 0;
  uint16_t maxPacketBytes = 0;
  uint8_t feedbackEp = 0;
  uint8_t feedbackInterval = 1;
  uint16_t feedbackMaxPacket = 0;
  bool formatPcmValid = false;
  bool continuousRate = false;
  uint32_t minRate = 0;
  uint32_t maxRate = 0;
  std::vector<uint32_t> discreteRates;
  int clockId = -1;
};

struct ParsedUsbAudioDevice {
  int controlIfaceNum = -1;
  uint8_t controlProtocol = 0;
  std::vector<uint8_t> allAudioInterfaces;
  std::vector<ClockSourceDesc> clockSources;
  std::vector<ClockSelectorDesc> clockSelectors;
  std::vector<InputTerminalDesc> inputTerminals;
  std::vector<AltSettingCandidate> playbackCandidates;
};

struct OpenUsbResult {
  bool ok = false;
  std::string error;
  int sampleRateHz = 0;
  int bitResolution = 0;
  int bytesPerSample = 0;
  int channels = 2;
  int uacVersion = 1;
  int ifaceNum = 0;
  int altSetting = 0;
  int outEp = 0;
  int feedbackEp = 0;
  int maxPacketBytes = 0;
  int packetsPerSec = 1000;
  bool kernelDetached = false;
  bool isHighSpeed = false;
  std::vector<int> supportedRates;
};

// Pure descriptor parser (exposed for unit tests + JNI open path)
ParsedUsbAudioDevice parseUsbAudioDescriptors(const uint8_t* raw, size_t len);

// Pick best candidate & target rate given USB bus speed + DAC descriptor capabilities
int scoreCandidateForTarget(
  const AltSettingCandidate& c,
  int targetRateHz,
  int preferredBits,
  int usbSpeed
);

uint32_t chooseRateForCandidate(
  const std::vector<uint32_t>& availableRates,
  uint32_t targetRateHz,
  bool allowContinuous,
  uint32_t minContinuous,
  uint32_t maxContinuous
);

uint32_t packetsPerSecondForEndpoint(int usbSpeed, uint8_t bInterval, uint16_t maxPacketBytes);

// Extract valid feedback rate (in frames/packet) if feedback buffer matches expected range
double parseAndValidateFeedbackFramesPerPacket(
  const uint8_t* fbBuf,
  int fbBytes,
  double nominalFramesPerPacket,
  bool isHighSpeed,
  int packetsPerSec
);

// Register JVM pointer so the native URB audio worker can set THREAD_PRIORITY_URGENT_AUDIO
void setJavaVmForAudioPriority(void* vm);

class VesperUsbAudioEngine {
public:
  VesperUsbAudioEngine() = default;
  ~VesperUsbAudioEngine();

  OpenUsbResult openAndStart(
    int fd,
    const uint8_t* rawDescriptors,
    size_t rawLen,
    int targetRateHz,
    int preferredBits,
    int bufferMs,
    int alreadyClaimedControlIface
  );

  int writePcm(const uint8_t* data, int offset, int lengthBytes);
  void setPaused(bool paused);
  void flush();
  void close();

  bool isOpen() const { return open_.load(); }
  bool isPaused() const { return paused_.load(); }
  int64_t getFramesWrittenToRing() const { return framesWrittenToRing_.load(); }
  int64_t getFramesCompletedByHardware() const { return framesCompleted_.load(); }
  int getUnderrunCount() const { return underrunCount_.load(); }
  int getBufferFillMs() const;
  int getBufferCapacityMs() const { return bufferCapacityMs_.load(); }

private:
  void urbWorkerLoop();
  bool programSampleRate(const AltSettingCandidate& cand, uint32_t rateHz, bool& rateConfirmed);
  std::vector<uint32_t> queryUac2ClockRanges(int clockId);
  bool claimInterfaceExclusive(uint8_t ifaceNum, bool& detachedKernel);
  void releaseClaimedInterfaces();
  bool setInterfaceAlt(uint8_t ifaceNum, uint8_t altSetting);

  int fd_ = -1;
  int controlIface_ = -1;
  uint8_t streamingIface_ = 0;
  uint8_t activeAltSetting_ = 0;
  uint8_t outEp_ = 0;
  uint8_t feedbackEp_ = 0;
  int uacVersion_ = 1;
  int clockId_ = -1;
  bool isHighSpeed_ = false;
  uint32_t sampleRateHz_ = 48000;
  int bytesPerSample_ = 2;
  int frameBytes_ = 4; // Stereo interleaved bytes/frame
  int maxPacketBytes_ = 512;
  int packetsPerSec_ = 1000;
  int packetsPerUrb_ = 8;
  int numUrbs_ = 4;

  std::vector<uint8_t> cppClaimedIfaces_;
  std::vector<uint8_t> kernelDetachedIfaces_;

  std::atomic<bool> open_{false};
  std::atomic<bool> stopRequested_{false};
  std::atomic<bool> paused_{false};
  std::atomic<bool> resetAccumRequested_{false};
  std::atomic<int> bufferCapacityMs_{40};

  mutable std::mutex ringMutex_;
  std::condition_variable ringNotFullCv_;
  std::condition_variable ringHasDataCv_;
  std::vector<uint8_t> ringBuf_;
  size_t ringReadPos_ = 0;
  size_t ringWritePos_ = 0;
  size_t ringFillBytes_ = 0;

  std::atomic<int64_t> framesWrittenToRing_{0};
  std::atomic<int64_t> framesCompleted_{0};
  std::atomic<int> underrunCount_{0};

  std::thread workerThread_;
};

} // namespace vesper::usb
