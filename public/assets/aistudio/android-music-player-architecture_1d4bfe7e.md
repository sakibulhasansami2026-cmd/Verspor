# Android Hi-Fi Music Player: Features, Architecture & Workflow

> Goal: ekta onek fast, modern "glass" UI wala Android music player, jeta USB DAC e bit-perfect play korte pare ebong DAC er **hardware volume** control korte pare.

---

## 0. Priority Decisions (updated)

### FLAC first
- App ta **FLAC-first** hisebe optimize hobe; MP3/AAC secondary support.
- Decoder: Media3 er **libflac extension** (NDK) – 16/24/32-bit, 44.1 kHz theke 384 kHz porjonto. Android er built-in FLAC decoder fallback hisebe.
- Output: 24-bit / 32-bit float PCM direct (no 16-bit downgrade), DAC e bit-perfect.
- FLAC tag (Vorbis Comment) full support: embedded album art, embedded lyrics, ReplayGain tag, multi-artist, disc/track number.
- Now Playing e format badge: `FLAC · 24bit · 96kHz · 2,345 kbps`.
- Hi-res FLAC er jonno bigger audio buffer + background decode thread, jate kono stutter na hoy.

### No upload: storage permission diye auto library
- Kono upload nai. Prothombar app khulle shudhu **storage permission** chabe:
  - Android 13+: `READ_MEDIA_AUDIO`
  - Android 12 ba purano: `READ_EXTERNAL_STORAGE`
- Permission dile app phone + SD card er sob gaan **automatically scan** kore library te niye ashbe.
- Duto main view:
  - **All Songs** – sob gaan ek list e (plus Albums / Artists / Genres)
  - **Folders** – phone e jemon folder ache, hubohu oivabe (folder tree browse, folder theke play)
- Notun gaan copy korle `ContentObserver` diye auto detect, app e nijei chole ashbe.
- Settings e "include / exclude folders" (e.g. WhatsApp audio, call recordings bad dewa).
- Jodi kono folder MediaStore e na ashe, "Add folder" (Storage Access Framework) diye manually add kora jabe.

```mermaid
flowchart LR
    A[First launch] --> B[Ask READ_MEDIA_AUDIO]
    B -->|Allowed| C[Scan MediaStore + SD card]
    B -->|Denied| X[Explain screen + retry]
    C --> D[Read FLAC tags + art]
    D --> E[(Room DB)]
    E --> F[All Songs view]
    E --> G[Folder view]
    H[New file copied] --> I[ContentObserver] --> C
```

---

## 1. Tech Stack (recommended)

| Layer | Choice | Keno |
|---|---|---|
| Language | **Kotlin** | Android er official, fast, safe |
| UI | **Jetpack Compose** + Material 3 | Modern, smooth animation, glass effect easy |
| Glass / blur | `RenderEffect` (Android 12+) + **Haze** library | Real-time frosted glass blur |
| Playback | **AndroidX Media3 (ExoPlayer)** + `MediaSessionService` | Gapless, background play, lockscreen, Android Auto |
| Decoders | ExoPlayer FFmpeg + FLAC extension | FLAC, ALAC, APE, WAV, OPUS, DSD (DoP) |
| USB DAC | Android 14+ `AudioMixerAttributes` (bit-perfect) + **custom USB driver (libusb / UsbManager, NDK C++)** | Bit-perfect output + DAC hardware volume |
| Native audio | **Oboe / AAudio** (C++) | Low latency custom output path |
| Database | **Room** (SQLite) + FTS4 | Instant search, library cache |
| DI | Hilt | Clean modules |
| Async | Coroutines + Flow | Smooth, non-blocking |
| Images | Coil (memory + disk cache) | Fast album art |
| Settings | DataStore | Lightweight preferences |
| Performance | Baseline Profiles, R8, Macrobenchmark | Fast startup (<500 ms target) |

---

## 2. Feature List

### Core playback
- Gapless playback, crossfade (0–12 s)
- Hi-res formats: FLAC, ALAC, WAV, AIFF, APE, OPUS, OGG, MP3, AAC, DSD (DSF/DFF via DoP)
- Up to 32-bit / 384 kHz output (DAC support onujayi)
- ReplayGain (track / album)
- Playback speed & pitch
- Queue: drag-to-reorder, play next, shuffle, repeat
- Resume position (podcast / audiobook mode)

### USB DAC / Hi-Fi
- **Bit-perfect mode** (Android mixer bypass, no resampling)
- **Hardware volume control**: phone er volume button chaple DAC er nijer volume change hobe (software gain na)
- Sample rate auto-switch (song er rate onujayi DAC switch)
- Output info badge: `FLAC 24bit / 96kHz → DAC (bit-perfect)`
- Per-device profile (prottek DAC er jonno alada settings)
- DSD over PCM (DoP) / native DSD (supported DAC e)

### Sound
- 10-band graphic + parametric EQ, presets, custom preset save
- Bass boost, virtualizer, loudness, limiter
- AutoEQ headphone profiles (import)
- Balance (L/R)

### Library
- Fast MediaStore + folder scan, incremental rescan
- Browse: Songs, Albums, Artists, Album Artists, Genres, Folders, Years, Composers
- Smart playlists (most played, recently added, never played)
- M3U import/export
- Instant search (FTS) – type korar sathe sathe result
- Tag editor + album art embed
- Duplicate finder, blacklist folders

### Lyrics & Visual
- Synced lyrics (.lrc, embedded) – karaoke style scroll
- Real-time visualizer / spectrum
- Dynamic color: album art theke theme color
- Animated / blurred album art background

### Modern Glass UI
- Frosted glass mini-player, bottom bar, sheets
- Album art e blur background, depth / parallax
- Smooth shared-element transitions (mini player → full player)
- Gesture: swipe to skip, swipe down to close
- Dark / AMOLED / Material You
- Haptic feedback

### System Integration
- Lockscreen & notification controls (MediaSession)
- Home screen widgets (Glance) – glass style
- Android Auto, Wear OS controls
- Bluetooth: LDAC/aptX info display, auto-resume on connect
- Sleep timer (song shesh hole stop option)
- Headset button controls, audio focus handling
- Chromecast (optional)

### Extras
- Scrobbling (Last.fm / ListenBrainz)
- Listening stats
- Backup / restore (settings + playlists)

---

## 3. System Architecture

Clean Architecture + MVVM, modular:

```mermaid
flowchart TB
    subgraph UI["UI Layer (Jetpack Compose + Glass)"]
        A1[Home / Library Screens]
        A2[Now Playing Screen]
        A3[Mini Player]
        A4[EQ / Settings / DAC Panel]
        VM[ViewModels - StateFlow]
    end

    subgraph DOMAIN["Domain Layer"]
        U1[Play / Queue UseCases]
        U2[Library UseCases]
        U3[DAC & Volume UseCases]
        U4[EQ UseCases]
    end

    subgraph DATA["Data Layer"]
        R1[MusicRepository]
        R2[PlaylistRepository]
        R3[SettingsRepository - DataStore]
        DB[(Room DB + FTS)]
        MS[MediaStore / Folder Scanner]
        TAG[Tag Reader - JAudioTagger / TagLib]
    end

    subgraph PLAYBACK["Playback Service (Foreground)"]
        SVC[MediaSessionService]
        EXO[ExoPlayer + FFmpeg/FLAC decoders]
        DSP[DSP Chain: ReplayGain → EQ → Crossfade]
        ROUTER{Output Router}
    end

    subgraph OUTPUT["Audio Output"]
        O1[Android AudioTrack - normal]
        O2[Android 14+ Bit-Perfect Mixer]
        O3[Custom USB Driver - NDK libusb]
        DAC[[USB DAC Hardware]]
        BT[Bluetooth / Speaker]
    end

    A1 & A2 & A3 & A4 --> VM --> U1 & U2 & U3 & U4
    U2 --> R1 --> DB
    R1 --> MS & TAG
    U1 --> SVC
    U3 --> O3
    U4 --> DSP
    SVC --> EXO --> DSP --> ROUTER
    ROUTER -->|Speaker / BT| O1 --> BT
    ROUTER -->|USB, Android 14+| O2 --> DAC
    ROUTER -->|USB, full control| O3 --> DAC
```

### Module structure
```
app/
core/
  ├── core-ui        (glass components, theme, Haze blur)
  ├── core-database  (Room, DAO, FTS)
  ├── core-common    (utils, dispatchers)
feature/
  ├── feature-library
  ├── feature-player
  ├── feature-eq
  ├── feature-lyrics
  ├── feature-settings
playback/
  ├── playback-service   (MediaSessionService, ExoPlayer)
  ├── playback-dsp       (EQ, ReplayGain, crossfade)
usb-audio/
  ├── usb-driver (C++ NDK: libusb, UAC1/UAC2)
  ├── usb-volume (UAC Feature Unit volume control)
```

---

## 4. USB DAC + Hardware Volume: kivabe kaj korbe

Android normally sob audio ke 48 kHz e resample kore ebong volume software e komay (quality loss). Amra 2 ta path rakhbo:

**Path A – Android 14+ Bit-Perfect (easy)**
- `AudioManager.getSupportedMixerAttributes(usbDevice)` diye supported format ber kora
- `setPreferredMixerAttributes(..., MIXER_BEHAVIOR_BIT_PERFECT)` set kora
- Ekhane Android stream volume fixed thake, tai volume button intercept kore DAC hardware volume e pathate hobe (Path B er volume part use kore)

**Path B – Custom USB Driver (full control, sob Android version e)**
- `UsbManager` diye DAC er permission nea → file descriptor NDK te pathano
- libusb diye USB Audio Class (UAC1/UAC2) isochronous stream e direct PCM pathano → Android mixer puro bypass
- **Hardware volume**: DAC er Feature Unit e USB control request `SET_CUR (VOLUME_CONTROL)` pathano. Ete DAC er nijer analog/digital volume change hoy, signal 100% bit-perfect thake
- `GET_MIN / GET_MAX / GET_RES` diye DAC er volume range (dB) ber kore slider map kora

```mermaid
sequenceDiagram
    participant U as User (Volume Button)
    participant S as PlaybackService
    participant V as UsbVolumeController (NDK)
    participant D as USB DAC

    U->>S: KEYCODE_VOLUME_UP
    S->>S: Bit-perfect mode on? → system volume block
    S->>V: setVolume(stepDb)
    V->>D: USB ctrl: SET_CUR Feature Unit Volume
    D-->>V: ACK
    V-->>S: current dB
    S-->>U: Glass volume overlay (-24.5 dB)
```

Note: kichu cheap DAC (dongle) e hardware volume control nai. Tokhon fallback hisebe 64-bit float software volume (dither shoho) use korbo ebong UI te bole dibo.

---

## 5. Playback Workflow

```mermaid
flowchart LR
    A[User taps song] --> B[ViewModel → PlayUseCase]
    B --> C[MediaController → Service]
    C --> D[ExoPlayer loads file]
    D --> E[Decoder: FLAC/DSD/MP3...]
    E --> F[DSP: ReplayGain → EQ → Crossfade]
    F --> G{USB DAC connected?}
    G -->|No| H[AudioTrack → Speaker/BT]
    G -->|Yes| I{Bit-perfect ON?}
    I -->|No| H
    I -->|Yes| J[Match DAC sample rate]
    J --> K[Bypass mixer → DAC]
    K --> L[Volume keys → DAC hardware volume]
    D --> M[Update MediaSession: notification, lockscreen, widget]
```

Note: Bit-perfect mode e EQ / crossfade dile ar "bit-perfect" thake na; tai UI te toggle diye user ke choose korte dibo ("Pure mode" vs "DSP mode").

---

## 6. App Startup & Library Workflow (fast korar jonno)

```mermaid
flowchart TB
    S[App launch] --> C[Room cache theke library instantly show]
    C --> UI[UI ready < 500ms]
    S --> BG[Background: WorkManager incremental scan]
    BG --> Q[MediaStore query: shudhu changed files - DATE_MODIFIED]
    Q --> T[Tag read parallel - coroutines]
    T --> DB[(Room update)]
    DB --> F[Flow → UI auto refresh]
```

### Speed checklist
- Library sob somoy Room cache theke load, scan background e
- Baseline Profiles → cold start 30–40% fast
- LazyColumn e stable keys, `@Immutable` state, unnecessary recomposition bondho
- Album art thumbnail size e decode (Coil), disk cache
- Blur shudhu Android 12+ e real, purano phone e semi-transparent fallback
- Audio thread high priority, DSP C++ / NEON e
- R8 full mode, unused code remove

---

## 7. Build Roadmap

| Phase | Kaj | Time (approx.) |
|---|---|---|
| 1. Foundation | Project setup, Room, scanner, library screens | 1–2 week |
| 2. Playback | Media3 service, queue, notification, gapless | 1–2 week |
| 3. Glass UI | Haze blur, now playing, mini player, animations | 1–2 week |
| 4. Hi-Fi | Android 14 bit-perfect, sample rate switch, output badge | 1 week |
| 5. USB Driver | NDK libusb, UAC2 streaming, hardware volume | 3–4 week (sobcheye kothin) |
| 6. Sound | EQ, ReplayGain, crossfade, AutoEQ | 1–2 week |
| 7. Extras | Lyrics, widgets, Android Auto, scrobble, stats | 2 week |
| 8. Polish | Baseline profiles, benchmark, testing on multiple DACs | 1 week |

Tip: Phase 5 shuru korar age Path A (Android 14+) diye MVP release kore felo. Custom USB driver onek complex; reference hisebe open-source **libusb**, **Media3**, ebong UAC2 spec dekhte paro.

---

## 8. Tools you need
- Android Studio (latest), Kotlin, NDK + CMake
- Ekta real Android phone (Android 14+ better) + 1–2 ta USB DAC (e.g., Apple dongle, FiiO, Moondrop) test er jonno
- USB-C OTG support
