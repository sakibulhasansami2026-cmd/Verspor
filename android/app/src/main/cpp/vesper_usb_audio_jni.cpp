#include "vesper_usb_audio.h"

#include <jni.h>
#include <memory>
#include <mutex>
#include <sstream>
#include <string>
#include <vector>

namespace {

std::mutex g_engineMutex;
std::unique_ptr<vesper::usb::VesperUsbAudioEngine> g_engine;

std::string jsonEscape(const std::string& s) {
  std::string out;
  out.reserve(s.size() + 8);
  for (char c : s) {
    switch (c) {
      case '\"': out += "\\\""; break;
      case '\\': out += "\\\\"; break;
      case '\b': out += "\\b"; break;
      case '\f': out += "\\f"; break;
      case '\n': out += "\\n"; break;
      case '\r': out += "\\r"; break;
      case '\t': out += "\\t"; break;
      default:
        if (static_cast<unsigned char>(c) < 0x20) {
          out += ' ';
        } else {
          out += c;
        }
        break;
    }
  }
  return out;
}

std::string formatOpenResultJson(const vesper::usb::OpenUsbResult& r) {
  std::ostringstream oss;
  oss << "{";
  oss << "\"ok\":" << (r.ok ? "true" : "false");
  oss << ",\"error\":\"" << jsonEscape(r.error) << "\"";
  oss << ",\"sampleRateHz\":" << r.sampleRateHz;
  oss << ",\"bitResolution\":" << r.bitResolution;
  oss << ",\"bytesPerSample\":" << r.bytesPerSample;
  oss << ",\"channels\":" << r.channels;
  oss << ",\"uacVersion\":" << r.uacVersion;
  oss << ",\"ifaceNum\":" << r.ifaceNum;
  oss << ",\"altSetting\":" << r.altSetting;
  oss << ",\"outEp\":" << r.outEp;
  oss << ",\"feedbackEp\":" << r.feedbackEp;
  oss << ",\"maxPacketBytes\":" << r.maxPacketBytes;
  oss << ",\"packetsPerSec\":" << r.packetsPerSec;
  oss << ",\"kernelDetached\":" << (r.kernelDetached ? "true" : "false");
  oss << ",\"isHighSpeed\":" << (r.isHighSpeed ? "true" : "false");
  oss << ",\"supportedRates\":[";
  for (size_t i = 0; i < r.supportedRates.size(); ++i) {
    if (i > 0) oss << ",";
    oss << r.supportedRates[i];
  }
  oss << "]}";
  return oss.str();
}

} // namespace

extern "C" {

JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* vm, void* /* reserved */) {
  vesper::usb::setJavaVmForAudioPriority(vm);
  return JNI_VERSION_1_6;
}

JNIEXPORT jstring JNICALL
Java_com_vesper_hifi_usb_NativeUsbAudioEngine_nativeOpenAndStart(
  JNIEnv* env,
  jobject /* thiz */,
  jint fd,
  jbyteArray rawDescriptors,
  jint targetRateHz,
  jint preferredBits,
  jint bufferMs,
  jint alreadyClaimedControlIface
) {
  vesper::usb::OpenUsbResult result{};
  if (rawDescriptors == nullptr) {
    result.error = "Null raw USB descriptors";
    return env->NewStringUTF(formatOpenResultJson(result).c_str());
  }

  jsize len = env->GetArrayLength(rawDescriptors);
  if (len <= 0) {
    result.error = "Empty raw USB descriptors";
    return env->NewStringUTF(formatOpenResultJson(result).c_str());
  }

  std::vector<uint8_t> bytes(static_cast<size_t>(len));
  env->GetByteArrayRegion(rawDescriptors, 0, len, reinterpret_cast<jbyte*>(bytes.data()));

  std::lock_guard<std::mutex> lk(g_engineMutex);
  if (!g_engine) {
    g_engine = std::make_unique<vesper::usb::VesperUsbAudioEngine>();
  }
  result = g_engine->openAndStart(
    static_cast<int>(fd),
    bytes.data(),
    bytes.size(),
    static_cast<int>(targetRateHz),
    static_cast<int>(preferredBits),
    static_cast<int>(bufferMs),
    static_cast<int>(alreadyClaimedControlIface)
  );
  return env->NewStringUTF(formatOpenResultJson(result).c_str());
}

JNIEXPORT jint JNICALL
Java_com_vesper_hifi_usb_NativeUsbAudioEngine_nativeWritePcm(
  JNIEnv* env,
  jobject /* thiz */,
  jbyteArray pcmBytes,
  jint offset,
  jint lengthBytes
) {
  if (pcmBytes == nullptr || lengthBytes <= 0 || offset < 0) return -1;
  jsize arrLen = env->GetArrayLength(pcmBytes);
  if (offset + lengthBytes > arrLen) return -1;

  vesper::usb::VesperUsbAudioEngine* eng = nullptr;
  {
    std::lock_guard<std::mutex> lk(g_engineMutex);
    eng = g_engine.get();
  }
  if (!eng || !eng->isOpen()) return -1;

  jbyte* ptr = env->GetByteArrayElements(pcmBytes, nullptr);
  if (!ptr) return -1;
  int written = eng->writePcm(
    reinterpret_cast<const uint8_t*>(ptr),
    static_cast<int>(offset),
    static_cast<int>(lengthBytes)
  );
  env->ReleaseByteArrayElements(pcmBytes, ptr, JNI_ABORT);
  return static_cast<jint>(written);
}

JNIEXPORT void JNICALL
Java_com_vesper_hifi_usb_NativeUsbAudioEngine_nativeSetPaused(
  JNIEnv* /* env */,
  jobject /* thiz */,
  jboolean paused
) {
  std::lock_guard<std::mutex> lk(g_engineMutex);
  if (g_engine && g_engine->isOpen()) {
    g_engine->setPaused(paused == JNI_TRUE);
  }
}

JNIEXPORT void JNICALL
Java_com_vesper_hifi_usb_NativeUsbAudioEngine_nativeFlush(
  JNIEnv* /* env */,
  jobject /* thiz */
) {
  std::lock_guard<std::mutex> lk(g_engineMutex);
  if (g_engine && g_engine->isOpen()) {
    g_engine->flush();
  }
}

JNIEXPORT jlong JNICALL
Java_com_vesper_hifi_usb_NativeUsbAudioEngine_nativeGetFramesWritten(
  JNIEnv* /* env */,
  jobject /* thiz */
) {
  std::lock_guard<std::mutex> lk(g_engineMutex);
  return g_engine ? static_cast<jlong>(g_engine->getFramesWrittenToRing()) : 0L;
}

JNIEXPORT jlong JNICALL
Java_com_vesper_hifi_usb_NativeUsbAudioEngine_nativeGetFramesCompleted(
  JNIEnv* /* env */,
  jobject /* thiz */
) {
  std::lock_guard<std::mutex> lk(g_engineMutex);
  return g_engine ? static_cast<jlong>(g_engine->getFramesCompletedByHardware()) : 0L;
}

JNIEXPORT jint JNICALL
Java_com_vesper_hifi_usb_NativeUsbAudioEngine_nativeGetUnderrunCount(
  JNIEnv* /* env */,
  jobject /* thiz */
) {
  std::lock_guard<std::mutex> lk(g_engineMutex);
  return g_engine ? static_cast<jint>(g_engine->getUnderrunCount()) : 0;
}

JNIEXPORT jint JNICALL
Java_com_vesper_hifi_usb_NativeUsbAudioEngine_nativeGetBufferFillMs(
  JNIEnv* /* env */,
  jobject /* thiz */
) {
  std::lock_guard<std::mutex> lk(g_engineMutex);
  return g_engine ? static_cast<jint>(g_engine->getBufferFillMs()) : 0;
}

JNIEXPORT jint JNICALL
Java_com_vesper_hifi_usb_NativeUsbAudioEngine_nativeGetBufferCapacityMs(
  JNIEnv* /* env */,
  jobject /* thiz */
) {
  std::lock_guard<std::mutex> lk(g_engineMutex);
  return g_engine ? static_cast<jint>(g_engine->getBufferCapacityMs()) : 0;
}

JNIEXPORT void JNICALL
Java_com_vesper_hifi_usb_NativeUsbAudioEngine_nativeClose(
  JNIEnv* /* env */,
  jobject /* thiz */
) {
  std::lock_guard<std::mutex> lk(g_engineMutex);
  if (g_engine) {
    g_engine->close();
  }
}

JNIEXPORT jboolean JNICALL
Java_com_vesper_hifi_usb_NativeUsbAudioEngine_nativeIsOpen(
  JNIEnv* /* env */,
  jobject /* thiz */
) {
  std::lock_guard<std::mutex> lk(g_engineMutex);
  return (g_engine && g_engine->isOpen()) ? JNI_TRUE : JNI_FALSE;
}

} // extern "C"
