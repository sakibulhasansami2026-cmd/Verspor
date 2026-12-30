-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod,JavascriptInterface

-keep class com.vesper.hifi.MainActivity { *; }
-keepclassmembers class com.vesper.hifi.bridge.VesperAndroidBridge {
  @android.webkit.JavascriptInterface <methods>;
}
-keep class com.vesper.hifi.bridge.** { *; }
-keep class com.vesper.hifi.media.** { *; }
-keep class com.vesper.hifi.usb.** { *; }
-keep class com.vesper.hifi.widget.** { *; }
-keep class com.vesper.hifi.lock.** { *; }
-keep class com.vesper.hifi.tile.** { *; }

-keepclasseswithmembernames,includedescriptorclasses class * {
  native <methods>;
}

-keep class org.json.** { *; }
-keep class androidx.webkit.** { *; }

