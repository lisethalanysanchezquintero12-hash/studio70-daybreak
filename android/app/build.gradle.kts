import java.io.File
import java.util.Properties
plugins {
    id("com.android.application")
    // START: FlutterFire Configuration
    id("com.google.gms.google-services")
    // END: FlutterFire Configuration
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}
val localProperties = Properties().apply {
    val propertiesFile = rootProject.file("local.properties")
    if (propertiesFile.exists()) {
        propertiesFile.inputStream().use { load(it) }
    }
}
android {
    namespace = "com.studio70.mensajeria"
    compileSdk = maxOf(flutter.compileSdkVersion, 37)
    ndkVersion = flutter.ndkVersion

    compileOptions {
        isCoreLibraryDesugaringEnabled = true
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        multiDexEnabled = true
        // TODO: Specify your own unique Application ID (https://developer.android.com/studio/build/application-id.html).
        applicationId = "com.studio70.mensajeria"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
        manifestPlaceholders["MAPS_API_KEY"] =
    localProperties.getProperty("MAPS_API_KEY", "")
    }

    signingConfigs {
        create("release") {
            val rutaFirma = System.getenv("STUDIO70_ANDROID_KEYSTORE")
            val claveFirma = System.getenv("STUDIO70_ANDROID_STORE_PASSWORD")

            if (!rutaFirma.isNullOrBlank() && !claveFirma.isNullOrBlank()) {
                storeFile = file(rutaFirma)
                storePassword = claveFirma
                keyAlias = "studio70-upload"
                keyPassword = claveFirma
                storeType = "PKCS12"
            }
        }
    }

    buildTypes {
        release {
            // STUDIO 70: firma privada de lanzamiento.
            // No se utiliza la firma debug en release.
            signingConfig = signingConfigs.getByName("release")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}

// STUDIO 70: impedir empaquetados release sin firma privada.
val verificarCredencialesReleaseStudio70 = tasks.register(
    "verificarCredencialesReleaseStudio70"
) {
    group = "verification"
    description = "Verifica las credenciales privadas de lanzamiento."

    doLast {
        val rutaFirma = System.getenv("STUDIO70_ANDROID_KEYSTORE")
        val claveFirma = System.getenv("STUDIO70_ANDROID_STORE_PASSWORD")

        if (rutaFirma.isNullOrBlank() || claveFirma.isNullOrBlank()) {
            throw GradleException(
                "STUDIO70_RELEASE_BLOQUEADO: faltan credenciales privadas."
            )
        }

        if (!File(rutaFirma).isFile) {
            throw GradleException(
                "STUDIO70_RELEASE_BLOQUEADO: certificado privado inexistente."
            )
        }
    }
}

tasks.configureEach {
    if (name in setOf(
            "preReleaseBuild",
            "assembleRelease",
            "bundleRelease",
            "packageRelease",
            "packageReleaseBundle",
            "signReleaseBundle",
            "validateSigningRelease"
        )
    ) {
        dependsOn(verificarCredencialesReleaseStudio70)
    }
}

dependencies {
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")
}
