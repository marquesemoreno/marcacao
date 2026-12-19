# App Conecta TV (Android TV / TV Box)

App pequeno em Kotlin (`android-tv/`) que abre a tela `/tv` do Conecta em tela cheia. As chamadas, os vídeos e o recado
continuam no site: mudou lá, muda na TV, sem instalar de novo. O app só cuida do que a página não consegue: falar em
português, abrir sozinho quando a internet volta, lembrar qual TV é e atender o controle remoto.

## Instalar numa TV
Vale para qualquer clínica: o mesmo APK serve em todas. Precisa de **Android 7.1.1 ou mais novo** (Android TV, Google TV,
TV Box, Fire TV). Samsung (Tizen) e LG (webOS) não são Android:
ligue uma TV Box no HDMI. O navegador de Samsung de 2020 ou mais antiga (Chrome 69) não roda o painel, que exige Chrome 80.

1. Copie o APK para um pendrive e abra na TV com um gerenciador de arquivos. Aceite "instalar de fontes desconhecidas" para ele.
   Pela rede: ative a depuração na TV e rode `adb connect IP_DA_TV` e `adb install -r app-release.apk`.
2. Abra **Conecta TV**. Aparece um código de 6 números.
3. No computador da clínica: Configurações › **TV da sala de espera** › **Conectar TV pelo código**.
4. A TV troca sozinha para o painel. Desligou e ligou: abra o app e ele já entra no painel.

O código vale 10 minutos e só funciona depois que alguém da clínica, logado, digita. Antes disso a TV não mostra nada da clínica.
Para desligar uma TV de longe: Configurações › TV › **Desligar** na lista.

### Na TV Box
- Desligue a proteção de tela e o "dormir" nas configurações do Android.
- **Voz:** Voltar › **Testar a voz**. Se o menu disser "sem voz em português", instale **Serviços de Voz do Google** e baixe
  o português (Configurações › Acessibilidade › Conversão de texto em voz). Sem voz, a TV segue com o gongo e o nome na tela.
- Se a tela ficar estranha em TV Box antiga, atualize o **Android System WebView** na Play Store.

### Controle remoto
**Voltar** ou **Menu** abre: Continuar, Recarregar, Testar a voz, Endereço do servidor, Desconectar esta TV e Sair.
Setas e OK andam no menu.

## Endereço do servidor e rede local
- Padrão: `https://www.conectasaudevc.com.br`.
- Servidor na rede da clínica: digite o IP, por exemplo `192.168.0.10:3000`. Sem `https`, o app só aceita IP de rede local
  (10.x, 172.16–31.x, 192.168.x) ou nome terminado em `.local`: pela internet os nomes dos pacientes iriam abertos.
- **Clínica** (opcional): o nome no endereço, por exemplo `urolaser`. A TV abre `/tv/urolaser` e só essa clínica consegue
  aprovar o código. O endereço sai do nome fantasia e aparece em Configurações › TV.
- Trocar o servidor desconecta a TV.

Hoje não existe servidor do Conecta dentro da clínica. Esse campo deixa o app pronto; sozinho, não faz a TV funcionar sem internet.

## Gerar o APK
Precisa do JDK 17 e do Android SDK (plataforma 35). Nesta máquina estão em `C:\Users\lucas\android-tools`. O Gradle vem pelo
`gradlew`. No PowerShell, dentro de `android-tv`:

```powershell
$env:JAVA_HOME="C:\Users\lucas\android-tools\jdk17"; $env:ANDROID_HOME="C:\Users\lucas\android-tools\sdk"
```
```powershell
.\gradlew.bat --no-daemon testDebugUnitTest assembleDebug
```

Sai em `app\build\outputs\apk\debug\app-debug.apk`. Serve para testar; **não instale o de teste nas clínicas**: a versão
assinada não atualiza por cima dele e seria preciso desinstalar TV por TV.

## Assinar (uma vez só)
A assinatura prova que a atualização veio de você. **Perdeu a chave ou a senha, não dá mais para atualizar** as TVs: só
desinstalando. Guarde duas cópias fora deste computador.

1. Crie a chave fora da pasta do projeto. O comando pede a senha na tela; não a escreva no chat nem no git:
   ```powershell
   & "C:\Users\lucas\android-tools\jdk17\bin\keytool.exe" -genkeypair -keystore "$HOME\conecta-tv.jks" -alias conecta-tv -keyalg RSA -keysize 4096 -validity 10000
   ```
2. Crie `android-tv\keystore.properties` (já está no `.gitignore`), com barras normais no caminho:
   ```properties
   storeFile=C:/Users/lucas/conecta-tv.jks
   storePassword=SUA_SENHA
   keyAlias=conecta-tv
   keyPassword=SUA_SENHA
   ```
3. Gere e confira:
   ```powershell
   .\gradlew.bat --no-daemon assembleRelease
   ```
   ```powershell
   & "C:\Users\lucas\android-tools\sdk\build-tools\35.0.0\apksigner.bat" verify --print-certs app\build\outputs\apk\release\app-release.apk
   ```

Se sair `app-release-unsigned.apk`, o `keystore.properties` não foi encontrado.

## Nova versão
Só quando mudar algo dentro de `android-tv/`. Em `app/build.gradle.kts`, some 1 em `versionCode`, mude `versionName`, gere o
release com a **mesma chave** e instale por cima. A TV continua conectada.

## Ainda não faz
- Abrir sozinho quando a TV liga: do Android 10 em diante o sistema barra isso para apps comuns.
- Atualizar sozinho: precisaria da Play Store (conta de desenvolvedor do Google).
