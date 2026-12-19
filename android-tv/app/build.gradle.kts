import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Chave de assinatura fora do git (docs/tv-android-apk.md). Sem o arquivo, o release sai sem assinar.
val signing = rootProject.file("keystore.properties").takeIf { it.exists() }
    ?.let { f -> Properties().apply { f.inputStream().use { load(it) } } }

android {
    namespace = "br.com.conectasaudevc.tv"
    compileSdk = 35

    defaultConfig {
        applicationId = "br.com.conectasaudevc.tv" // nunca mudar: a TV veria como outro app
        minSdk = 25 // antes do 7.1.1 o Android não confia no certificado do site (Let's Encrypt)
        targetSdk = 35
        versionCode = 1 // some 1 a cada versão, senão a TV recusa a atualização
        versionName = "1.0"
    }
    buildFeatures { buildConfig = true }
    signingConfigs {
        if (signing != null) create("release") {
            storeFile = file(signing.getProperty("storeFile"))
            storePassword = signing.getProperty("storePassword")
            keyAlias = signing.getProperty("keyAlias")
            keyPassword = signing.getProperty("keyPassword")
        }
    }
    buildTypes {
        release { signingConfig = signingConfigs.findByName("release") }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    testImplementation("junit:junit:4.13.2")
}
