-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt
-keepclassmembers class kotlinx.serialization.json.** {
    *** Companion;
}
-keep,includedescriptorclasses class com.tradersjourney.app.core.network.**$$serializer { *; }
-keepclassmembers class com.tradersjourney.app.core.network.** {
    *** Companion;
}
