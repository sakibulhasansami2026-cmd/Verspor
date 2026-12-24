import java.util.Properties

plugins {
  id("com.android.application")
  id("org.jetbrains.kotlin.android")
}

android {
  namespace = "com.vesper.hifi"
  compileSdk = 35

  defaultConfig {
    applicationId = "com.vesper.hifi"
    minSdk = 26
    targetSdk = 35
    versionCode = 1
    versionName = "1.0.0"

    ndk {
      abiFilters += listOf("arm64-v8a", "armeabi-v7a", "x86_64")
    }

    externalNativeBuild {
      cmake {
        cppFlags += listOf("-std=c++17", "-O3")
      }
    }
  }

  externalNativeBuild {
    cmake {
      path = file("src/main/cpp/CMakeLists.txt")
      version = "3.22.1"
    }
  }

  signingConfigs {
    val keystorePropsFile = rootProject.file("keystore.properties")
    val keystoreProps = Properties().apply {
      if (keystorePropsFile.exists()) {
        keystorePropsFile.inputStream().use { stream -> load(stream) }
      }
    }
    val storePath = keystoreProps.getProperty("storeFile") ?: System.getenv("VESPER_KEYSTORE_PATH")
    val storePass = keystoreProps.getProperty("storePassword") ?: System.getenv("VESPER_KEYSTORE_PASSWORD")
    val aliasName = keystoreProps.getProperty("keyAlias") ?: System.getenv("VESPER_KEY_ALIAS")
    val aliasPass = keystoreProps.getProperty("keyPassword") ?: System.getenv("VESPER_KEY_PASSWORD")
    if (!storePath.isNullOrBlank() && !storePass.isNullOrBlank() && !aliasName.isNullOrBlank() && !aliasPass.isNullOrBlank()) {
      create("release") {
        storeFile = file(storePath)
        storePassword = storePass
        keyAlias = aliasName
        keyPassword = aliasPass
      }
    }
  }

  buildTypes {
    release {
      isMinifyEnabled = true
      isShrinkResources = true
      signingConfigs.findByName("release")?.let { signingConfig = it }
      proguardFiles(
        getDefaultProguardFile("proguard-android-optimize.txt"),
        "proguard-rules.pro"
      )
    }
    debug {
      applicationIdSuffix = ".debug"
      isDebuggable = true
    }
  }

  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_21
    targetCompatibility = JavaVersion.VERSION_21
  }

  kotlinOptions {
    jvmTarget = "21"
  }

  androidResources {
    noCompress += listOf("flac", "wav", "dsf", "dff", "ogg", "opus", "mp3", "m4a")
  }
}

dependencies {
  implementation("androidx.core:core-ktx:1.15.0")
  implementation("androidx.appcompat:appcompat:1.7.0")
  implementation("androidx.activity:activity-ktx:1.9.3")
  implementation("androidx.webkit:webkit:1.12.1")
  implementation("androidx.media:media:1.7.0")
}
