cmake_minimum_required(VERSION 3.22.1)
project("vesper_usb_audio" LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

add_library(
  vesper_usb_audio
  SHARED
  vesper_usb_audio.cpp
  vesper_usb_audio_jni.cpp
)

target_compile_options(
  vesper_usb_audio
  PRIVATE
  -O3
  -Wall
  -Wextra
  -Wno-unused-parameter
  -fno-exceptions
)

find_library(log-lib log)

target_link_libraries(
  vesper_usb_audio
  PRIVATE
  ${log-lib}
)
